import type { WhatsAppConfig } from './whatsappClient';

export function getWhatsAppConfig(): WhatsAppConfig {
  const graphApiVersion = process.env.GRAPH_API_VERSION;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const wabaId = process.env.WHATSAPP_WABA_ID;

  if (!graphApiVersion || !phoneNumberId || !accessToken || !wabaId) {
    throw new Error('WhatsApp configuration is missing');
  }

  return {
    graphApiVersion,
    phoneNumberId,
    accessToken,
    wabaId,
  };
}
