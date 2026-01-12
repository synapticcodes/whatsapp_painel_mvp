import type { ConversationDTO, MessageDTO } from '../types';
import type { MessageRow } from '../db/queries';

type ConversationSummaryRow = {
  id: string;
  contact_id: string;
  contact_wa_id: string;
  contact_display_name: string | null;
  last_message_at: string | null;
  unread_count: number;
  last_text_body: string | null;
  last_type: string | null;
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
  excluded_folder_slugs: string[] | null;
};

function buildPreview(params: { textBody: string | null; type: string | null }) {
  if ((params.type === 'text' || params.type === 'template') && params.textBody) {
    return params.textBody.length > 50
      ? `${params.textBody.slice(0, 50)}...`
      : params.textBody;
  }
  if (!params.type) {
    return undefined;
  }
  if (params.type === 'image') {
    return '[image]';
  }
  if (params.type === 'document') {
    return '[document]';
  }
  return `[${params.type}]`;
}

export function mapConversationSummary(row: ConversationSummaryRow): ConversationDTO {
  const candidate =
    row.candidate_id === null
      ? undefined
      : {
          id: row.candidate_id,
          idConversa: row.candidate_id_conversa ?? undefined,
          leadNome: row.candidate_lead_nome ?? undefined,
          stage: row.candidate_stage ?? undefined,
          scoreTotal: row.candidate_score_total ?? undefined,
          status: row.candidate_status ?? undefined,
          hardFail: row.candidate_hard_fail ?? undefined,
          lastInteractionAt: row.candidate_last_interaction_at ?? undefined,
          email: row.candidate_email ?? undefined,
          timezone: row.candidate_timezone ?? undefined,
          aiDisabled: row.candidate_ai_disabled ?? undefined,
        };
  return {
    id: row.id,
    contact: {
      id: row.contact_id,
      waId: row.contact_wa_id,
      displayName: row.contact_display_name ?? undefined,
      candidate,
    },
    lastMessageAt: row.last_message_at ?? undefined,
    unreadCount: row.unread_count,
    lastMessagePreview: buildPreview({
      textBody: row.last_text_body,
      type: row.last_type,
    }),
    folders: row.folder_slugs ?? [],
    excludedFolders: row.excluded_folder_slugs ?? [],
  };
}

export function mapMessageRow(row: MessageRow): MessageDTO {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    waMessageId: row.wa_message_id ?? undefined,
    direction: row.direction,
    source: row.source,
    type: row.type,
    textBody: row.text_body ?? undefined,
    mediaId: row.media_id ?? undefined,
    mediaMimeType: row.media_mime_type ?? undefined,
    mediaFilename: row.media_filename ?? undefined,
    status: row.status,
    createdAt: row.created_at,
    timestampWa: row.timestamp_wa ?? undefined,
    replyToWaMessageId: row.wa_context_message_id ?? undefined,
  };
}
