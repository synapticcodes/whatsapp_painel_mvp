export type ConversationDTO = {
  id: string;
  contact: {
    id: string;
    waId: string;
    displayName?: string;
    candidate?: {
      id: string;
      idConversa?: string;
      leadNome?: string;
      stage?: string;
      scoreTotal?: number;
      status?: string;
      hardFail?: boolean;
      lastInteractionAt?: string;
      email?: string;
      timezone?: string;
      aiDisabled?: boolean;
    };
  };
  lastMessageAt?: string;
  unreadCount: number;
  lastMessagePreview?: string;
  folders?: string[];
  excludedFolders?: string[];
};

export type FolderDTO = {
  id: string;
  slug: string;
  name: string;
};

export type MessageDTO = {
  id: string;
  conversationId: string;
  waMessageId?: string;
  direction: 'inbound' | 'outbound';
  source?: 'inbound' | 'operator' | 'agent';
  type: 'text' | 'image' | 'document' | 'audio' | 'unknown' | string;
  textBody?: string;
  mediaId?: string;
  mediaFilename?: string;
  mediaMimeType?: string;
  status: 'received' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  createdAt: string;
  timestampWa?: string;
  replyToWaMessageId?: string;
};

export type TemplateComponent = {
  type?: string;
  text?: string;
};

export type TemplateDTO = {
  name: string;
  language: string;
  status?: string;
  components?: TemplateComponent[];
};
