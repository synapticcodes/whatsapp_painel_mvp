import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  getConversationSummary,
  getConversationWithContact,
  getLastInboundMessage,
  getMessageById,
  insertMessage,
  listConversations,
  listFolders,
  listMessages,
  markConversationRead,
  addConversationToFolder,
  removeConversationFromFolder,
  upsertContact,
  upsertConversation,
  updateConversationLastMessage,
} from '../db/queries';
import { rateLimit } from '../middleware/rateLimit';
import { emitConversationUpsert, emitMessageNew } from '../realtime/socket';
import { logError, logInfo, logWarn } from '../utils/logger';
import { mapConversationSummary, mapMessageRow } from '../utils/mappers';
import {
  markMessageRead,
  sendMediaMessage,
  sendTemplateMessage,
  sendTextMessage,
  uploadMedia,
  getMediaUrl,
  downloadMedia,
  listMessageTemplates,
  WhatsAppApiError,
} from '../whatsapp/whatsappClient';
import { getWhatsAppConfig } from '../whatsapp/config';
import type { ConversationDTO } from '../types';
import { Readable } from 'stream';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

router.get('/conversations', async (_req, res) => {
  const rows = await listConversations();
  const data: ConversationDTO[] = rows.map(mapConversationSummary);
  res.json(data);
});

router.get('/folders', async (_req, res) => {
  const rows = await listFolders();
  res.json(rows);
});

router.post('/folders/:folderSlug/add', async (req, res) => {
  const schema = z.object({
    conversationId: z.string().uuid(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid payload' } });
  }
  const folderSlug = req.params.folderSlug;
  const { conversationId } = parsed.data;
  const updated = await addConversationToFolder({ conversationId, folderSlug });
  if (!updated) {
    return res.status(404).json({ error: { message: 'Folder not found' } });
  }
  const summary = await getConversationSummary(conversationId);
  if (summary) {
    emitConversationUpsert(mapConversationSummary(summary));
  }
  return res.status(204).send();
});

router.post('/folders/:folderSlug/remove', async (req, res) => {
  const schema = z.object({
    conversationId: z.string().uuid(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid payload' } });
  }
  const folderSlug = req.params.folderSlug;
  const { conversationId } = parsed.data;
  const updated = await removeConversationFromFolder({ conversationId, folderSlug });
  if (!updated) {
    return res.status(404).json({ error: { message: 'Folder not found' } });
  }
  const summary = await getConversationSummary(conversationId);
  if (summary) {
    emitConversationUpsert(mapConversationSummary(summary));
  }
  return res.status(204).send();
});

router.get('/conversations/:conversationId/messages', async (req, res) => {
  const schema = z.object({
    conversationId: z.string().uuid(),
    limit: z.coerce.number().min(1).max(200).optional(),
    before: z.string().uuid().optional(),
  });
  const parsed = schema.safeParse({
    conversationId: req.params.conversationId,
    limit: req.query.limit,
    before: req.query.before,
  });
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid query params' } });
  }
  const { conversationId, limit, before } = parsed.data;
  const rows = await listMessages({
    conversationId,
    limit: limit ?? 50,
    beforeMessageId: before ?? null,
  });
  res.json(rows.map(mapMessageRow));
});

router.get('/templates', async (req, res) => {
  const schema = z.object({
    limit: z.coerce.number().min(1).max(200).optional(),
  });
  const parsed = schema.safeParse({ limit: req.query.limit });
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid query params' } });
  }
  const { limit } = parsed.data;
  const config = getWhatsAppConfig();
  try {
    const templates = await listMessageTemplates({ config, limit });
    return res.json(templates);
  } catch (err) {
    const apiError = err as WhatsAppApiError;
    logError({
      event_type: 'templates_list_failed',
      request_id: req.requestId,
      error: apiError.message,
    });
    return res.status(502).json({
      error: { code: 'WHATSAPP_API_ERROR', message: apiError.message },
    });
  }
});

router.post('/auth/signout', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: { message: 'Unauthorized' } });
  }
  const token = authHeader.slice(7);
  const authUrl = process.env.NEON_AUTH_URL;
  if (!authUrl) {
    return res.status(500).json({ error: { message: 'NEON_AUTH_URL missing' } });
  }
  const url = authUrl.endsWith('/') ? `${authUrl}sign-out` : `${authUrl}/sign-out`;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) {
      return res.status(502).json({ error: { message: 'Failed to sign out' } });
    }
    return res.status(204).send();
  } catch (err) {
    logError({
      event_type: 'auth_signout_failed',
      request_id: req.requestId,
      error: (err as Error).message,
    });
    return res.status(502).json({ error: { message: 'Failed to sign out' } });
  }
});

router.post('/messages/n8n', rateLimit, async (req, res) => {
  const schema = z.object({
    wa_id: z.string().min(6).max(20),
    text: z.string().min(1).max(4096),
    display_name: z.string().min(1).max(200).optional(),
    store_only: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid payload' } });
  }

  const { wa_id: waId, text, display_name: displayName, store_only: storeOnly } = parsed.data;
  const requestId = req.requestId;
  const now = new Date();

  const contact = await upsertContact({ waId, displayName });
  const conversation = await upsertConversation({
    contactId: contact.id,
    lastMessageAt: null,
    unreadIncrement: 0,
  });

  if (!storeOnly) {
    const lastInbound = await getLastInboundMessage(conversation.id);
    const lastInboundAt = lastInbound?.timestamp_wa ?? lastInbound?.created_at ?? null;
    if (!lastInboundAt) {
      return res.status(400).json({
        error: {
          code: 'OUTSIDE_WINDOW',
          message: 'Outside customer service window. Use a template message.',
        },
      });
    }

    const lastInboundTime = new Date(lastInboundAt).getTime();
    if (Date.now() - lastInboundTime > 24 * 60 * 60 * 1000) {
      return res.status(400).json({
        error: {
          code: 'OUTSIDE_WINDOW',
          message: 'Outside customer service window. Use a template message.',
        },
      });
    }
  }

  const config = getWhatsAppConfig();

  try {
    if (storeOnly) {
    const message = await insertMessage({
      conversationId: conversation.id,
      waMessageId: null,
      waContextMessageId: null,
      direction: 'outbound',
      source: 'agent',
      type: 'text',
      textBody: text,
      status: 'sent',
      timestampWa: now,
    });
      await updateConversationLastMessage({
        conversationId: conversation.id,
        lastMessageAt: now,
      });
      if (message) {
        const dto = mapMessageRow(message);
        emitMessageNew(conversation.id, dto);
        const summary = await getConversationSummary(conversation.id);
        if (summary) {
          emitConversationUpsert(mapConversationSummary(summary));
        }
        logInfo({
          event_type: 'message_outbound_n8n_stored',
          request_id: requestId,
        });
        return res.json(dto);
      }
      return res.status(500).json({ error: { message: 'Failed to persist message' } });
    }

    const response = await sendTextMessage({
      config,
      to: waId,
      text,
    });

    const message = await insertMessage({
      conversationId: conversation.id,
      waMessageId: response.waMessageId,
      waContextMessageId: null,
      direction: 'outbound',
      source: 'agent',
      type: 'text',
      textBody: text,
      status: 'sent',
      timestampWa: now,
    });

    await updateConversationLastMessage({
      conversationId: conversation.id,
      lastMessageAt: now,
    });

    if (message) {
      const dto = mapMessageRow(message);
      emitMessageNew(conversation.id, dto);
      const summary = await getConversationSummary(conversation.id);
      if (summary) {
        emitConversationUpsert(mapConversationSummary(summary));
      }
      logInfo({
        event_type: 'message_outbound_n8n',
        request_id: requestId,
        wa_message_id: response.waMessageId,
      });
      return res.json(dto);
    }

    return res.status(500).json({ error: { message: 'Failed to persist message' } });
  } catch (err) {
    const apiError = err as WhatsAppApiError;
    const failed = await insertMessage({
      conversationId: conversation.id,
      direction: 'outbound',
      source: 'agent',
      type: 'text',
      textBody: text,
      status: 'failed',
      errorCode: apiError.code?.toString(),
      errorMessage: apiError.message,
      timestampWa: now,
    });
    await updateConversationLastMessage({
      conversationId: conversation.id,
      lastMessageAt: now,
    });
    if (failed?.wa_message_id) {
      emitMessageNew(conversation.id, mapMessageRow(failed));
    }
    if (failed) {
      const summary = await getConversationSummary(conversation.id);
      if (summary) {
        emitConversationUpsert(mapConversationSummary(summary));
      }
    }
    logError({
      event_type: 'message_send_failed_n8n',
      request_id: requestId,
      error: apiError.message,
    });
    return res.status(502).json({
      error: {
        code: 'WHATSAPP_API_ERROR',
        message: apiError.message,
      },
    });
  }
});

router.post('/messages/template', rateLimit, async (req, res) => {
  const schema = z.object({
    conversationId: z.string().uuid(),
    templateName: z.string().min(1).max(512),
    languageCode: z.string().min(2).max(16),
    bodyParams: z.array(z.string().min(1).max(1024)).max(20).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid payload' } });
  }

  const { conversationId, templateName, languageCode, bodyParams } = parsed.data;
  const requestId = req.requestId;

  const conversation = await getConversationWithContact(conversationId);
  if (!conversation) {
    return res.status(404).json({ error: { message: 'Conversation not found' } });
  }

  const components = bodyParams?.length
    ? [
        {
          type: 'body' as const,
          parameters: bodyParams.map((text) => ({ type: 'text' as const, text })),
        },
      ]
    : undefined;

  const config = getWhatsAppConfig();
  const now = new Date();

  try {
    const response = await sendTemplateMessage({
      config,
      to: conversation.contact_wa_id,
      templateName,
      languageCode,
      components,
    });

    const message = await insertMessage({
      conversationId,
      waMessageId: response.waMessageId,
      direction: 'outbound',
      source: 'operator',
      type: 'template',
      textBody: `Modelo: ${templateName}`,
      status: 'sent',
      timestampWa: now,
    });

    await updateConversationLastMessage({
      conversationId,
      lastMessageAt: now,
    });

    if (message) {
      const dto = mapMessageRow(message);
      emitMessageNew(conversationId, dto);
      const summary = await getConversationSummary(conversationId);
      if (summary) {
        emitConversationUpsert(mapConversationSummary(summary));
      }
      logInfo({
        event_type: 'message_outbound_template',
        request_id: requestId,
        wa_message_id: response.waMessageId,
      });
      return res.json(dto);
    }

    return res.status(500).json({ error: { message: 'Failed to persist message' } });
  } catch (err) {
    const apiError = err as WhatsAppApiError;
    const failed = await insertMessage({
      conversationId,
      direction: 'outbound',
      source: 'operator',
      type: 'template',
      textBody: `Modelo: ${templateName}`,
      status: 'failed',
      errorCode: apiError.code?.toString(),
      errorMessage: apiError.message,
      timestampWa: now,
    });
    await updateConversationLastMessage({
      conversationId,
      lastMessageAt: now,
    });
    if (failed?.wa_message_id) {
      emitMessageNew(conversationId, mapMessageRow(failed));
    }
    if (failed) {
      const summary = await getConversationSummary(conversationId);
      if (summary) {
        emitConversationUpsert(mapConversationSummary(summary));
      }
    }
    logError({
      event_type: 'message_send_failed_template',
      request_id: requestId,
      error: apiError.message,
    });
    return res.status(502).json({
      error: {
        code: 'WHATSAPP_API_ERROR',
        message: apiError.message,
      },
    });
  }
});

router.post('/messages', rateLimit, async (req, res) => {
  const schema = z.object({
    conversationId: z.string().uuid(),
    type: z.literal('text'),
    text: z.string().min(1).max(4096),
    replyToMessageId: z.string().uuid().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid payload' } });
  }

  const { conversationId, text, replyToMessageId } = parsed.data;
  const requestId = req.requestId;

  const conversation = await getConversationWithContact(conversationId);
  if (!conversation) {
    return res.status(404).json({ error: { message: 'Conversation not found' } });
  }

  const lastInbound = await getLastInboundMessage(conversationId);
  const lastInboundAt = lastInbound?.timestamp_wa ?? lastInbound?.created_at ?? null;
  if (!lastInboundAt) {
    return res.status(400).json({
      error: {
        code: 'OUTSIDE_WINDOW',
        message: 'Outside customer service window. Use a template message.',
      },
    });
  }

  const lastInboundTime = new Date(lastInboundAt).getTime();
  if (Date.now() - lastInboundTime > 24 * 60 * 60 * 1000) {
    return res.status(400).json({
      error: {
        code: 'OUTSIDE_WINDOW',
        message: 'Outside customer service window. Use a template message.',
      },
    });
  }

  let replyToWaMessageId: string | undefined;
  if (replyToMessageId) {
    const replyMessage = await getMessageById(replyToMessageId);
    if (!replyMessage?.wa_message_id) {
      return res.status(400).json({ error: { message: 'Invalid reply target' } });
    }
    replyToWaMessageId = replyMessage.wa_message_id;
  }

  const config = getWhatsAppConfig();
  const now = new Date();

  try {
    const response = await sendTextMessage({
      config,
      to: conversation.contact_wa_id,
      text,
      replyToWaMessageId,
    });

    const message = await insertMessage({
      conversationId,
      waMessageId: response.waMessageId,
      waContextMessageId: replyToWaMessageId ?? null,
      direction: 'outbound',
      source: 'operator',
      type: 'text',
      textBody: text,
      status: 'sent',
      timestampWa: now,
    });

    await updateConversationLastMessage({
      conversationId,
      lastMessageAt: now,
    });

    if (message) {
      const dto = mapMessageRow(message);
      emitMessageNew(conversationId, dto);
      const summary = await getConversationSummary(conversationId);
      if (summary) {
        emitConversationUpsert(mapConversationSummary(summary));
      }
      logInfo({
        event_type: 'message_outbound',
        request_id: requestId,
        wa_message_id: response.waMessageId,
      });
      return res.json(dto);
    }

    return res.status(500).json({ error: { message: 'Failed to persist message' } });
  } catch (err) {
    const apiError = err as WhatsAppApiError;
    const failed = await insertMessage({
      conversationId,
      direction: 'outbound',
      source: 'operator',
      type: 'text',
      textBody: text,
      status: 'failed',
      errorCode: apiError.code?.toString(),
      errorMessage: apiError.message,
      timestampWa: now,
    });
    await updateConversationLastMessage({
      conversationId,
      lastMessageAt: now,
    });
    if (failed?.wa_message_id) {
      emitMessageNew(conversationId, mapMessageRow(failed));
    }
    if (failed) {
      const summary = await getConversationSummary(conversationId);
      if (summary) {
        emitConversationUpsert(mapConversationSummary(summary));
      }
    }
    logError({
      event_type: 'message_send_failed',
      request_id: requestId,
      error: apiError.message,
    });
    return res.status(502).json({
      error: {
        code: 'WHATSAPP_API_ERROR',
        message: apiError.message,
      },
    });
  }
});

router.post('/conversations/:conversationId/mark-read', async (req, res) => {
  const schema = z.object({ conversationId: z.string().uuid() });
  const parsed = schema.safeParse({ conversationId: req.params.conversationId });
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid conversation id' } });
  }
  const { conversationId } = parsed.data;
  const updated = await markConversationRead(conversationId);
  if (!updated) {
    return res.status(404).json({ error: { message: 'Conversation not found' } });
  }

  const lastInbound = await getLastInboundMessage(conversationId);
  if (lastInbound?.wa_message_id) {
    try {
      await sendReadReceipt(lastInbound.wa_message_id);
    } catch (err) {
      logWarn({
        event_type: 'mark_read_failed',
        conversation_id: conversationId,
        error: (err as Error).message,
      });
    }
  }

  const summary = await getConversationSummary(conversationId);
  if (summary) {
    emitConversationUpsert(mapConversationSummary(summary));
  }
  return res.status(204).send();
});

async function sendReadReceipt(waMessageId: string) {
  const config = getWhatsAppConfig();
  await markMessageRead({ config, waMessageId });
}

router.post('/media/upload', rateLimit, upload.single('file'), async (req, res) => {
  const schema = z.object({
    conversationId: z.string().uuid(),
    type: z.enum(['image', 'document']),
  });
  const parsed = schema.safeParse({
    conversationId: req.query.conversationId,
    type: req.query.type,
  });
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid query params' } });
  }
  const { conversationId, type } = parsed.data;
  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: { message: 'File is required' } });
  }

  const conversation = await getConversationWithContact(conversationId);
  if (!conversation) {
    return res.status(404).json({ error: { message: 'Conversation not found' } });
  }

  const lastInbound = await getLastInboundMessage(conversationId);
  const lastInboundAt = lastInbound?.timestamp_wa ?? lastInbound?.created_at ?? null;
  if (!lastInboundAt || Date.now() - new Date(lastInboundAt).getTime() > 24 * 60 * 60 * 1000) {
    return res.status(400).json({
      error: {
        code: 'OUTSIDE_WINDOW',
        message: 'Outside customer service window. Use a template message.',
      },
    });
  }

  const config = getWhatsAppConfig();
  const now = new Date();

  try {
    const mediaId = await uploadMedia({
      config,
      file: file.buffer,
      mimeType: file.mimetype,
      filename: file.originalname,
    });

    const response = await sendMediaMessage({
      config,
      to: conversation.contact_wa_id,
      type,
      mediaId,
    });

    const message = await insertMessage({
      conversationId,
      waMessageId: response.waMessageId,
      direction: 'outbound',
      source: 'operator',
      type,
      mediaId,
      mediaMimeType: file.mimetype,
      mediaFilename: file.originalname,
      status: 'sent',
      timestampWa: now,
    });

    await updateConversationLastMessage({ conversationId, lastMessageAt: now });
    if (message) {
      const dto = mapMessageRow(message);
      emitMessageNew(conversationId, dto);
      const summary = await getConversationSummary(conversationId);
      if (summary) {
        emitConversationUpsert(mapConversationSummary(summary));
      }
      return res.json(dto);
    }
    return res.status(500).json({ error: { message: 'Failed to persist message' } });
  } catch (err) {
    const apiError = err as WhatsAppApiError;
    const failed = await insertMessage({
      conversationId,
      direction: 'outbound',
      source: 'operator',
      type,
      mediaMimeType: file.mimetype,
      mediaFilename: file.originalname,
      status: 'failed',
      errorCode: apiError.code?.toString(),
      errorMessage: apiError.message,
      timestampWa: now,
    });
    await updateConversationLastMessage({ conversationId, lastMessageAt: now });
    if (failed?.wa_message_id) {
      emitMessageNew(conversationId, mapMessageRow(failed));
    }
    if (failed) {
      const summary = await getConversationSummary(conversationId);
      if (summary) {
        emitConversationUpsert(mapConversationSummary(summary));
      }
    }
    logError({
      event_type: 'media_send_failed',
      conversation_id: conversationId,
      error: apiError.message,
    });
    return res.status(502).json({
      error: { code: 'WHATSAPP_API_ERROR', message: apiError.message },
    });
  }
});

router.get('/media/:mediaId/proxy', async (req, res) => {
  const schema = z.object({ mediaId: z.string().min(1) });
  const parsed = schema.safeParse({ mediaId: req.params.mediaId });
  if (!parsed.success) {
    return res.status(400).json({ error: { message: 'Invalid media id' } });
  }
  const { mediaId } = parsed.data;
  const config = getWhatsAppConfig();

  try {
    const mediaInfo = await getMediaUrl({ config, mediaId });
    const upstream = await downloadMedia({ config, url: mediaInfo.url });
    if (!upstream.ok || !upstream.body) {
      return res.status(502).json({ error: { message: 'Failed to download media' } });
    }
    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') ||
        mediaInfo.mime_type ||
        'application/octet-stream'
    );
    res.setHeader('Cache-Control', 'no-store');
    Readable.fromWeb(upstream.body as unknown as any).pipe(res);
  } catch (err) {
    logError({
      event_type: 'media_proxy_failed',
      media_id: mediaId,
      error: (err as Error).message,
    });
    res.status(502).json({ error: { message: 'Failed to proxy media' } });
  }
});

export default router;
