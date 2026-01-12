import express from 'express';
import crypto from 'crypto';
import {
  getConversationSummary,
  incrementConversationUnread,
  insertMessage,
  insertWebhookEvent,
  markAgentMessagesReadBefore,
  updateMessageStatus,
  upsertContact,
  upsertConversation,
} from '../db/queries';
import { emitConversationUpsert, emitMessageNew, emitMessageStatus } from '../realtime/socket';
import { logInfo, logWarn } from '../utils/logger';
import { mapConversationSummary, mapMessageRow } from '../utils/mappers';

const router = express.Router();

function verifySignature(params: {
  rawBody: Buffer | undefined;
  signatureHeader: string | undefined;
  appSecret: string | undefined;
  n8nSecret: string | undefined;
  n8nHeader: string | undefined;
}) {
  const { rawBody, signatureHeader, appSecret, n8nSecret, n8nHeader } = params;
  if (n8nSecret && n8nHeader && n8nSecret === n8nHeader) {
    return true;
  }
  if (!rawBody || !signatureHeader || !appSecret) {
    return false;
  }
  const expected =
    'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const signature = Buffer.from(signatureHeader, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  if (signature.length !== expectedBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(signature, expectedBuffer);
}

router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send('Forbidden');
});

router.post('/', async (req, res) => {
  const requestId = req.requestId;
  const signatureHeader = req.header('x-hub-signature-256') || undefined;
  const appSecret = process.env.META_APP_SECRET;
  const n8nSecret = process.env.N8N_WEBHOOK_SECRET;
  const n8nHeader = req.header('x-n8n-webhook-secret') || undefined;
  const isValid = verifySignature({
    rawBody: req.rawBody,
    signatureHeader,
    appSecret,
    n8nSecret,
    n8nHeader,
  });

  if (!isValid) {
    try {
      await insertWebhookEvent({
        eventType: 'invalid_signature',
        waObject: (req.body && req.body.object) || null,
        payload: req.body,
      });
    } catch (err) {
      logWarn({
        event_type: 'webhook_event_store_failed',
        request_id: requestId,
        error: (err as Error).message,
      });
    }
    logWarn({
      event_type: 'webhook_invalid_signature',
      request_id: requestId,
    });
    return res.status(200).send('Invalid signature');
  }

  try {
    const body = req.body as Record<string, any>;
    const values: any[] = [];

    if (Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        const changes = entry?.changes || [];
        for (const change of changes) {
          if (change?.value) {
            values.push(change.value);
          }
        }
      }
    } else if (body?.field === 'messages' || body?.messages || body?.statuses) {
      values.push(body);
    }

    let eventType: 'inbound_message' | 'status_update' | 'unknown' = 'unknown';

    for (const value of values) {
      const contacts = value.contacts || [];
      const contactProfile = contacts[0];
      const displayName = contactProfile?.profile?.name || null;

      const messages = value.messages || [];
      if (messages.length) {
        eventType = 'inbound_message';
      }
      for (const message of messages) {
        const waId = message.from || contactProfile?.wa_id;
        if (!waId || !message.id) {
          continue;
        }
        const timestampWa = message.timestamp
          ? new Date(Number(message.timestamp) * 1000)
          : null;
        const contact = await upsertContact({
          waId,
          displayName,
          lastSeenAt: timestampWa,
        });
        const conversation = await upsertConversation({
          contactId: contact.id,
          lastMessageAt: timestampWa,
          unreadIncrement: 0,
        });

        const media =
          message.image ||
          message.document ||
          message.audio ||
          message.video ||
          message.sticker;

        const inserted = await insertMessage({
          conversationId: conversation.id,
          waMessageId: message.id,
          waContextMessageId: message.context?.id ?? null,
          direction: 'inbound',
          source: 'inbound',
          type: message.type || 'unknown',
          textBody: message.text?.body ?? null,
          mediaId: media?.id ?? null,
          mediaMimeType: media?.mime_type ?? null,
          mediaFilename: media?.filename ?? null,
          status: 'received',
          timestampWa,
        });

        if (!inserted) {
          logWarn({
            event_type: 'webhook_duplicate_message',
            wa_message_id: message.id,
            request_id: requestId,
          });
          continue;
        }

        await incrementConversationUnread({
          conversationId: conversation.id,
          lastMessageAt: timestampWa,
        });

        const cutoff = new Date(inserted.created_at);
        const marked = await markAgentMessagesReadBefore({
          conversationId: conversation.id,
          beforeDate: cutoff,
        });
        for (const message of marked) {
          if (!message.wa_message_id) {
            continue;
          }
          emitMessageStatus(conversation.id, {
            waMessageId: message.wa_message_id,
            status: 'read',
            timestamp: cutoff.toISOString(),
          });
        }
        if (marked.length) {
          logInfo({
            event_type: 'agent_messages_marked_read',
            request_id: requestId,
            conversation_id: conversation.id,
            count: marked.length,
          });
        }

        const dto = mapMessageRow(inserted);
        emitMessageNew(conversation.id, dto);
        const summary = await getConversationSummary(conversation.id);
        if (summary) {
          emitConversationUpsert(mapConversationSummary(summary));
        }
        logInfo({
          event_type: 'webhook_message_received',
          wa_message_id: message.id,
          request_id: requestId,
        });
      }

      const statuses = value.statuses || [];
      if (statuses.length) {
        eventType = 'status_update';
      }
      for (const status of statuses) {
        const waMessageId = status.id;
        if (!waMessageId) {
          continue;
        }
        const statusValue = ['sent', 'delivered', 'read', 'failed'].includes(status.status)
          ? status.status
          : 'failed';
        const timestampWa = status.timestamp
          ? new Date(Number(status.timestamp) * 1000)
          : null;
        const errorInfo = status.errors?.[0];
        const updated = await updateMessageStatus({
          waMessageId,
          status: statusValue,
          timestampWa,
          errorCode: errorInfo?.code?.toString(),
          errorMessage: errorInfo?.title || errorInfo?.message,
        });
        if (!updated) {
          logWarn({
            event_type: 'status_unknown_message',
            wa_message_id: waMessageId,
            request_id: requestId,
          });
          continue;
        }
        emitMessageStatus(updated.conversation_id, {
          waMessageId,
          status: statusValue,
          timestamp: timestampWa?.toISOString(),
          errorCode: errorInfo?.code?.toString(),
          errorMessage: errorInfo?.title || errorInfo?.message,
        });
      }
    }

    await insertWebhookEvent({
      eventType,
      waObject: (body.object as string) || null,
      payload: body,
    });
  } catch (err) {
    logWarn({
      event_type: 'webhook_processing_error',
      request_id: requestId,
      error: (err as Error).message,
    });
  }

  return res.status(200).send('OK');
});

export default router;
