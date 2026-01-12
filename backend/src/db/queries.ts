import { pool } from './pool';

export type ContactRow = {
  id: string;
  wa_id: string;
  display_name: string | null;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ConversationRow = {
  id: string;
  contact_id: string;
  last_message_at: string | null;
  unread_count: number;
  is_open: boolean;
  created_at: string;
  updated_at: string;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  wa_message_id: string | null;
  wa_context_message_id: string | null;
  direction: 'inbound' | 'outbound';
  source: 'inbound' | 'operator' | 'agent';
  type: string;
  text_body: string | null;
  media_id: string | null;
  media_mime_type: string | null;
  media_filename: string | null;
  status: 'received' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  error_code: string | null;
  error_message: string | null;
  timestamp_wa: string | null;
  created_at: string;
};

export async function insertWebhookEvent(params: {
  eventType: string;
  waObject: string | null;
  payload: unknown;
}) {
  const { eventType, waObject, payload } = params;
  await pool.query(
    `INSERT INTO wa_inbox.webhook_events (event_type, wa_object, payload)
     VALUES ($1, $2, $3)`,
    [eventType, waObject, payload]
  );
}

export async function upsertContact(params: {
  waId: string;
  displayName?: string | null;
  lastSeenAt?: Date | null;
}): Promise<ContactRow> {
  const { waId, displayName, lastSeenAt } = params;
  const result = await pool.query<ContactRow>(
    `INSERT INTO wa_inbox.contacts (wa_id, display_name, last_seen_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (wa_id) DO UPDATE
     SET display_name = COALESCE(EXCLUDED.display_name, wa_inbox.contacts.display_name),
         last_seen_at = COALESCE(EXCLUDED.last_seen_at, wa_inbox.contacts.last_seen_at),
         updated_at = now()
     RETURNING *`,
    [waId, displayName ?? null, lastSeenAt ?? null]
  );
  return result.rows[0];
}

export async function upsertConversation(params: {
  contactId: string;
  lastMessageAt: Date | null;
  unreadIncrement: number;
}): Promise<ConversationRow> {
  const { contactId, lastMessageAt, unreadIncrement } = params;
  const result = await pool.query<ConversationRow>(
    `INSERT INTO wa_inbox.conversations (contact_id, last_message_at, unread_count)
     VALUES ($1, $2, $3)
     ON CONFLICT (contact_id) DO UPDATE
     SET last_message_at = EXCLUDED.last_message_at,
         updated_at = now(),
         unread_count = wa_inbox.conversations.unread_count + $3
     RETURNING *`,
    [contactId, lastMessageAt, unreadIncrement]
  );
  return result.rows[0];
}

export async function updateConversationLastMessage(params: {
  conversationId: string;
  lastMessageAt: Date | null;
}): Promise<ConversationRow> {
  const { conversationId, lastMessageAt } = params;
  const result = await pool.query<ConversationRow>(
    `UPDATE wa_inbox.conversations
     SET last_message_at = $2,
         updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [conversationId, lastMessageAt]
  );
  return result.rows[0];
}

export async function incrementConversationUnread(params: {
  conversationId: string;
  lastMessageAt: Date | null;
}): Promise<ConversationRow | null> {
  const { conversationId, lastMessageAt } = params;
  const result = await pool.query<ConversationRow>(
    `UPDATE wa_inbox.conversations
     SET unread_count = unread_count + 1,
         last_message_at = $2,
         updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [conversationId, lastMessageAt]
  );
  return result.rows[0] ?? null;
}

export async function markConversationRead(conversationId: string): Promise<ConversationRow | null> {
  const result = await pool.query<ConversationRow>(
    `UPDATE wa_inbox.conversations
     SET unread_count = 0,
         updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [conversationId]
  );
  return result.rows[0] ?? null;
}

export async function insertMessage(params: {
  conversationId: string;
  waMessageId?: string | null;
  waContextMessageId?: string | null;
  direction: 'inbound' | 'outbound';
  source?: MessageRow['source'];
  type: string;
  textBody?: string | null;
  mediaId?: string | null;
  mediaMimeType?: string | null;
  mediaFilename?: string | null;
  status: MessageRow['status'];
  errorCode?: string | null;
  errorMessage?: string | null;
  timestampWa?: Date | null;
}): Promise<MessageRow | null> {
  const {
    conversationId,
    waMessageId,
    waContextMessageId,
    direction,
    source,
    type,
    textBody,
    mediaId,
    mediaMimeType,
    mediaFilename,
    status,
    errorCode,
    errorMessage,
    timestampWa,
  } = params;

  const result = await pool.query<MessageRow>(
    `INSERT INTO wa_inbox.messages (
       conversation_id,
       wa_message_id,
       wa_context_message_id,
       direction,
       source,
       type,
       text_body,
       media_id,
       media_mime_type,
       media_filename,
       status,
       error_code,
       error_message,
       timestamp_wa
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (wa_message_id) DO NOTHING
     RETURNING *`,
    [
      conversationId,
      waMessageId ?? null,
      waContextMessageId ?? null,
      direction,
      source ?? (direction === 'inbound' ? 'inbound' : 'operator'),
      type,
      textBody ?? null,
      mediaId ?? null,
      mediaMimeType ?? null,
      mediaFilename ?? null,
      status,
      errorCode ?? null,
      errorMessage ?? null,
      timestampWa ?? null,
    ]
  );

  if (result.rows[0]) {
    return result.rows[0];
  }

  if (waMessageId) {
    const existing = await pool.query<MessageRow>(
      `SELECT * FROM wa_inbox.messages WHERE wa_message_id = $1`,
      [waMessageId]
    );
    return existing.rows[0] ?? null;
  }

  return null;
}

export async function updateMessageStatus(params: {
  waMessageId: string;
  status: MessageRow['status'];
  timestampWa?: Date | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}): Promise<MessageRow | null> {
  const { waMessageId, status, timestampWa, errorCode, errorMessage } = params;
  const result = await pool.query<MessageRow>(
    `UPDATE wa_inbox.messages
     SET status = $2,
         error_code = $3,
         error_message = $4,
         timestamp_wa = COALESCE($5, timestamp_wa)
     WHERE wa_message_id = $1
     RETURNING *`,
    [waMessageId, status, errorCode ?? null, errorMessage ?? null, timestampWa ?? null]
  );
  return result.rows[0] ?? null;
}

export async function markAgentMessagesReadBefore(params: {
  conversationId: string;
  beforeDate: Date;
}): Promise<MessageRow[]> {
  const { conversationId, beforeDate } = params;
  const result = await pool.query<MessageRow>(
    `UPDATE wa_inbox.messages
     SET status = 'read'
     WHERE conversation_id = $1
       AND direction = 'outbound'
       AND source = 'agent'
       AND status IN ('queued', 'sent', 'delivered')
       AND created_at <= $2
     RETURNING *`,
    [conversationId, beforeDate]
  );
  return result.rows;
}

export async function getMessageById(messageId: string): Promise<MessageRow | null> {
  const result = await pool.query<MessageRow>(
    `SELECT * FROM wa_inbox.messages WHERE id = $1`,
    [messageId]
  );
  return result.rows[0] ?? null;
}

export async function getLastInboundMessage(conversationId: string): Promise<MessageRow | null> {
  const result = await pool.query<MessageRow>(
    `SELECT * FROM wa_inbox.messages
     WHERE conversation_id = $1 AND direction = 'inbound'
     ORDER BY timestamp_wa DESC NULLS LAST, created_at DESC
     LIMIT 1`,
    [conversationId]
  );
  return result.rows[0] ?? null;
}

export async function getConversationWithContact(conversationId: string) {
  const result = await pool.query<
    ConversationRow & { contact_wa_id: string; contact_display_name: string | null }
  >(
    `SELECT c.*, ct.wa_id AS contact_wa_id, ct.display_name AS contact_display_name
     FROM wa_inbox.conversations c
     JOIN wa_inbox.contacts ct ON ct.id = c.contact_id
     WHERE c.id = $1`,
    [conversationId]
  );
  return result.rows[0] ?? null;
}

export async function listConversations() {
  const result = await pool.query<
    ConversationRow & {
      contact_id: string;
      contact_wa_id: string;
      contact_display_name: string | null;
      last_text_body: string | null;
      last_type: string | null;
      last_direction: string | null;
      candidate_id: string | null;
      candidate_id_conversa: string | null;
      candidate_lead_nome: string | null;
      candidate_stage: string | null;
      candidate_score_total: number | null;
      candidate_status: string | null;
      candidate_hard_fail: boolean | null;
      candidate_last_interaction_at: string | null;
      candidate_email: string | null;
      candidate_timezone: string | null;
      candidate_ai_disabled: boolean | null;
      folder_slugs: string[] | null;
      excluded_folder_slugs: string[] | null;
    }
  >(
    `SELECT c.*,
            ct.wa_id AS contact_wa_id,
            ct.display_name AS contact_display_name,
            lm.text_body AS last_text_body,
            lm.type AS last_type,
            lm.direction AS last_direction,
            cc.candidate_id AS candidate_id,
            cc.id_conversa AS candidate_id_conversa,
            cc.lead_nome AS candidate_lead_nome,
            cc.stage AS candidate_stage,
            cc.score_total AS candidate_score_total,
            cc.status AS candidate_status,
            cc.hard_fail AS candidate_hard_fail,
            cc.last_interaction_at AS candidate_last_interaction_at,
            cc.candidate_email AS candidate_email,
            cc.timezone AS candidate_timezone,
            cc.ai_disabled AS candidate_ai_disabled,
            COALESCE(folders.folder_slugs, ARRAY[]::text[]) AS folder_slugs,
            COALESCE(exclusions.excluded_folder_slugs, ARRAY[]::text[]) AS excluded_folder_slugs
     FROM wa_inbox.conversations c
     JOIN wa_inbox.contacts ct ON ct.id = c.contact_id
     LEFT JOIN wa_inbox.contact_candidates cc ON cc.id_conversa = ct.wa_id
     LEFT JOIN LATERAL (
       SELECT ARRAY_AGG(f.slug ORDER BY f.slug) AS folder_slugs
       FROM wa_inbox.conversation_folders cf
       JOIN wa_inbox.folders f ON f.id = cf.folder_id
       WHERE cf.conversation_id = c.id
     ) folders ON true
     LEFT JOIN LATERAL (
       SELECT ARRAY_AGG(f.slug ORDER BY f.slug) AS excluded_folder_slugs
       FROM wa_inbox.conversation_folder_exclusions cfe
       JOIN wa_inbox.folders f ON f.id = cfe.folder_id
       WHERE cfe.conversation_id = c.id
     ) exclusions ON true
     LEFT JOIN LATERAL (
       SELECT m.text_body, m.type, m.direction
       FROM wa_inbox.messages m
       WHERE m.conversation_id = c.id
       ORDER BY m.created_at DESC
       LIMIT 1
     ) lm ON true
     ORDER BY c.last_message_at DESC NULLS LAST`
  );
  return result.rows;
}

export async function getConversationSummary(conversationId: string) {
  const result = await pool.query<
    ConversationRow & {
      contact_id: string;
      contact_wa_id: string;
      contact_display_name: string | null;
      last_text_body: string | null;
      last_type: string | null;
      last_direction: string | null;
      candidate_id: string | null;
      candidate_id_conversa: string | null;
      candidate_lead_nome: string | null;
      candidate_stage: string | null;
      candidate_score_total: number | null;
      candidate_status: string | null;
      candidate_hard_fail: boolean | null;
      candidate_last_interaction_at: string | null;
      candidate_email: string | null;
      candidate_timezone: string | null;
      candidate_ai_disabled: boolean | null;
      folder_slugs: string[] | null;
      excluded_folder_slugs: string[] | null;
    }
  >(
    `SELECT c.*,
            ct.wa_id AS contact_wa_id,
            ct.display_name AS contact_display_name,
            lm.text_body AS last_text_body,
            lm.type AS last_type,
            lm.direction AS last_direction,
            cc.candidate_id AS candidate_id,
            cc.id_conversa AS candidate_id_conversa,
            cc.lead_nome AS candidate_lead_nome,
            cc.stage AS candidate_stage,
            cc.score_total AS candidate_score_total,
            cc.status AS candidate_status,
            cc.hard_fail AS candidate_hard_fail,
            cc.last_interaction_at AS candidate_last_interaction_at,
            cc.candidate_email AS candidate_email,
            cc.timezone AS candidate_timezone,
            cc.ai_disabled AS candidate_ai_disabled,
            COALESCE(folders.folder_slugs, ARRAY[]::text[]) AS folder_slugs,
            COALESCE(exclusions.excluded_folder_slugs, ARRAY[]::text[]) AS excluded_folder_slugs
     FROM wa_inbox.conversations c
     JOIN wa_inbox.contacts ct ON ct.id = c.contact_id
     LEFT JOIN wa_inbox.contact_candidates cc ON cc.id_conversa = ct.wa_id
     LEFT JOIN LATERAL (
       SELECT ARRAY_AGG(f.slug ORDER BY f.slug) AS folder_slugs
       FROM wa_inbox.conversation_folders cf
       JOIN wa_inbox.folders f ON f.id = cf.folder_id
       WHERE cf.conversation_id = c.id
     ) folders ON true
     LEFT JOIN LATERAL (
       SELECT ARRAY_AGG(f.slug ORDER BY f.slug) AS excluded_folder_slugs
       FROM wa_inbox.conversation_folder_exclusions cfe
       JOIN wa_inbox.folders f ON f.id = cfe.folder_id
       WHERE cfe.conversation_id = c.id
     ) exclusions ON true
     LEFT JOIN LATERAL (
       SELECT m.text_body, m.type, m.direction
       FROM wa_inbox.messages m
       WHERE m.conversation_id = c.id
       ORDER BY m.created_at DESC
       LIMIT 1
     ) lm ON true
     WHERE c.id = $1`,
    [conversationId]
  );
  return result.rows[0] ?? null;
}

export async function listMessages(params: {
  conversationId: string;
  limit: number;
  beforeMessageId?: string | null;
}): Promise<MessageRow[]> {
  const { conversationId, limit, beforeMessageId } = params;
  const result = await pool.query<MessageRow>(
    `WITH anchor AS (
       SELECT created_at FROM wa_inbox.messages WHERE id = $2
     )
     SELECT * FROM wa_inbox.messages
     WHERE conversation_id = $1
      AND ($2::uuid IS NULL OR created_at < (SELECT created_at FROM anchor))
     ORDER BY created_at DESC
     LIMIT $3`,
    [conversationId, beforeMessageId ?? null, limit]
  );
  return result.rows.reverse();
}

export async function listFolders() {
  const result = await pool.query<{
    id: string;
    slug: string;
    name: string;
  }>(
    `SELECT id, slug, name
     FROM wa_inbox.folders
     ORDER BY name ASC`
  );
  return result.rows;
}

export async function addConversationToFolder(params: {
  conversationId: string;
  folderSlug: string;
}) {
  const { conversationId, folderSlug } = params;
  const folder = await pool.query<{ id: string }>(
    `SELECT id FROM wa_inbox.folders WHERE slug = $1`,
    [folderSlug]
  );
  const folderId = folder.rows[0]?.id;
  if (!folderId) {
    return null;
  }
  await pool.query(
    `INSERT INTO wa_inbox.conversation_folders (conversation_id, folder_id)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [conversationId, folderId]
  );
  await pool.query(
    `DELETE FROM wa_inbox.conversation_folder_exclusions
     WHERE conversation_id = $1 AND folder_id = $2`,
    [conversationId, folderId]
  );
  return folderId;
}

export async function removeConversationFromFolder(params: {
  conversationId: string;
  folderSlug: string;
}) {
  const { conversationId, folderSlug } = params;
  const folder = await pool.query<{ id: string }>(
    `SELECT id FROM wa_inbox.folders WHERE slug = $1`,
    [folderSlug]
  );
  const folderId = folder.rows[0]?.id;
  if (!folderId) {
    return null;
  }
  await pool.query(
    `DELETE FROM wa_inbox.conversation_folders
     WHERE conversation_id = $1 AND folder_id = $2`,
    [conversationId, folderId]
  );
  await pool.query(
    `INSERT INTO wa_inbox.conversation_folder_exclusions (conversation_id, folder_id)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [conversationId, folderId]
  );
  return folderId;
}
