import type { ConversationDTO, FolderDTO, MessageDTO, TemplateDTO } from '../types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

function getAuthHeader() {
  if (!authToken) {
    return undefined;
  }
  return `Bearer ${authToken}`;
}

async function request<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const authHeader = getAuthHeader();
  const headers = new Headers(init?.headers || {});
  if (authHeader) {
    headers.set('Authorization', authHeader);
  }
  const res = await fetch(input, {
    credentials: 'include',
    ...init,
    headers,
  });
  if (!res.ok) {
    const text = await res.text();
    try {
      const data = JSON.parse(text);
      throw new Error(data.error?.message || 'Request failed');
    } catch {
      throw new Error(text || 'Request failed');
    }
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export async function fetchConversations(): Promise<ConversationDTO[]> {
  return request(`${API_BASE}/api/conversations`);
}

export async function fetchFolders(): Promise<FolderDTO[]> {
  return request(`${API_BASE}/api/folders`);
}

export async function addConversationToFolder(params: {
  conversationId: string;
  folderSlug: string;
}): Promise<void> {
  await request(`${API_BASE}/api/folders/${params.folderSlug}/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId: params.conversationId }),
  });
}

export async function removeConversationFromFolder(params: {
  conversationId: string;
  folderSlug: string;
}): Promise<void> {
  await request(`${API_BASE}/api/folders/${params.folderSlug}/remove`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId: params.conversationId }),
  });
}

export async function fetchMessages(
  conversationId: string,
  limit = 50,
  beforeMessageId?: string
): Promise<MessageDTO[]> {
  const params = new URLSearchParams();
  params.set('limit', limit.toString());
  if (beforeMessageId) {
    params.set('before', beforeMessageId);
  }
  return request(`${API_BASE}/api/conversations/${conversationId}/messages?${params}`);
}

export async function fetchTemplates(limit = 100): Promise<TemplateDTO[]> {
  const params = new URLSearchParams();
  params.set('limit', limit.toString());
  return request(`${API_BASE}/api/templates?${params}`);
}

export async function sendMessage(params: {
  conversationId: string;
  text: string;
  replyToMessageId?: string;
}): Promise<MessageDTO> {
  return request(`${API_BASE}/api/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      conversationId: params.conversationId,
      type: 'text',
      text: params.text,
      replyToMessageId: params.replyToMessageId,
    }),
  });
}

export async function sendTemplateMessage(params: {
  conversationId: string;
  templateName: string;
  languageCode: string;
  bodyParams?: string[];
}): Promise<MessageDTO> {
  return request(`${API_BASE}/api/messages/template`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      conversationId: params.conversationId,
      templateName: params.templateName,
      languageCode: params.languageCode,
      bodyParams: params.bodyParams,
    }),
  });
}

export async function signOut(): Promise<void> {
  await request(`${API_BASE}/api/auth/signout`, {
    method: 'POST',
  });
}

export async function markConversationRead(conversationId: string): Promise<void> {
  await request(`${API_BASE}/api/conversations/${conversationId}/mark-read`, {
    method: 'POST',
  });
}

export async function uploadMedia(params: {
  conversationId: string;
  type: 'image' | 'document';
  file: File;
}): Promise<MessageDTO> {
  const form = new FormData();
  form.append('file', params.file);
  const url = `${API_BASE}/api/media/upload?conversationId=${params.conversationId}&type=${params.type}`;
  return request(url, {
    method: 'POST',
    body: form,
  });
}
