import { logError } from '../utils/logger';

export type WhatsAppConfig = {
  graphApiVersion: string;
  phoneNumberId: string;
  accessToken: string;
  wabaId: string;
};

type GraphError = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

export class WhatsAppApiError extends Error {
  status: number;
  code?: number;
  raw: unknown;

  constructor(message: string, status: number, code?: number, raw?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.raw = raw;
  }
}

function getBaseUrl(config: WhatsAppConfig) {
  return `https://graph.facebook.com/${config.graphApiVersion}`;
}

async function graphRequest<T>(
  config: WhatsAppConfig,
  path: string,
  options: RequestInit
): Promise<T> {
  const url = `${getBaseUrl(config)}/${path}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      ...(options.headers || {}),
    },
  });

  const text = await response.text();
  const json = text ? (JSON.parse(text) as T | GraphError) : ({} as T);

  if (!response.ok) {
    const errorBody = json as GraphError;
    logError({
      event_type: 'whatsapp_api_error',
      status: response.status,
      body: errorBody,
    });
    const message =
      errorBody.error?.message || `WhatsApp API error (${response.status})`;
    throw new WhatsAppApiError(message, response.status, errorBody.error?.code, errorBody);
  }

  return json as T;
}

export async function sendTextMessage(params: {
  config: WhatsAppConfig;
  to: string;
  text: string;
  replyToWaMessageId?: string;
}) {
  const { config, to, text, replyToWaMessageId } = params;
  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    to,
    type: 'text',
    text: { body: text },
  };
  if (replyToWaMessageId) {
    payload.context = { message_id: replyToWaMessageId };
  }

  const response = await graphRequest<{
    messages?: { id: string }[];
  }>(config, `${config.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const waMessageId = response.messages?.[0]?.id;
  if (!waMessageId) {
    throw new WhatsAppApiError('Missing message id from WhatsApp API', 502);
  }
  return { waMessageId };
}

export async function markMessageRead(params: {
  config: WhatsAppConfig;
  waMessageId: string;
}) {
  const { config, waMessageId } = params;
  await graphRequest<{ success: boolean }>(config, `${config.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: waMessageId,
    }),
  });
}

export async function uploadMedia(params: {
  config: WhatsAppConfig;
  file: Buffer;
  mimeType: string;
  filename: string;
}) {
  const { config, file, mimeType, filename } = params;
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(file)], { type: mimeType }), filename);
  form.append('type', mimeType);
  form.append('messaging_product', 'whatsapp');

  const response = await graphRequest<{ id: string }>(config, `${config.phoneNumberId}/media`, {
    method: 'POST',
    body: form,
  });

  return response.id;
}

export async function sendMediaMessage(params: {
  config: WhatsAppConfig;
  to: string;
  type: 'image' | 'document';
  mediaId: string;
  caption?: string;
}) {
  const { config, to, type, mediaId, caption } = params;
  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    to,
    type,
    [type]: {
      id: mediaId,
      ...(caption ? { caption } : {}),
    },
  };

  const response = await graphRequest<{
    messages?: { id: string }[];
  }>(config, `${config.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const waMessageId = response.messages?.[0]?.id;
  if (!waMessageId) {
    throw new WhatsAppApiError('Missing message id from WhatsApp API', 502);
  }
  return { waMessageId };
}

export type TemplateComponentParam = {
  type: 'text';
  text: string;
};

export type TemplateComponent = {
  type: 'body';
  parameters: TemplateComponentParam[];
};

export async function sendTemplateMessage(params: {
  config: WhatsAppConfig;
  to: string;
  templateName: string;
  languageCode: string;
  components?: TemplateComponent[];
}) {
  const { config, to, templateName, languageCode, components } = params;
  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: languageCode },
      ...(components && components.length ? { components } : {}),
    },
  };

  const response = await graphRequest<{
    messages?: { id: string }[];
  }>(config, `${config.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const waMessageId = response.messages?.[0]?.id;
  if (!waMessageId) {
    throw new WhatsAppApiError('Missing message id from WhatsApp API', 502);
  }
  return { waMessageId };
}

export type TemplateSummary = {
  name: string;
  language: string;
  status?: string;
  components?: Array<{ type?: string; text?: string }>;
};

export async function listMessageTemplates(params: {
  config: WhatsAppConfig;
  limit?: number;
}) {
  const { config, limit } = params;
  const query = new URLSearchParams({
    fields: 'name,language,components,status',
    limit: String(limit ?? 100),
  });
  const response = await graphRequest<{
    data?: Array<{
      name: string;
      language: string;
      status?: string;
      components?: Array<{ type?: string; text?: string }>;
    }>;
  }>(config, `${config.wabaId}/message_templates?${query.toString()}`, {
    method: 'GET',
  });
  return (response.data || []).map((item) => ({
    name: item.name,
    language: item.language,
    status: item.status,
    components: item.components,
  }));
}

export async function getMediaUrl(params: { config: WhatsAppConfig; mediaId: string }) {
  const { config, mediaId } = params;
  const response = await graphRequest<{ url: string; mime_type?: string }>(
    config,
    mediaId,
    { method: 'GET' }
  );
  return response;
}

export async function downloadMedia(params: { config: WhatsAppConfig; url: string }) {
  const { config, url } = params;
  return fetch(url, {
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
    },
  });
}
