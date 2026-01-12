import { io, Socket } from 'socket.io-client';
import type { ConversationDTO, MessageDTO } from '../types';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || window.location.origin;

let socket: Socket | null = null;

export function connectSocket(params: {
  onMessageNew: (message: MessageDTO) => void;
  onMessageStatus: (update: {
    waMessageId: string;
    status: string;
    timestamp?: string;
    errorCode?: string;
    errorMessage?: string;
  }) => void;
  onConversationUpsert: (conversation: ConversationDTO) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  authToken?: string | null;
}) {
  socket = io(SOCKET_URL, {
    withCredentials: true,
    auth: params.authToken ? { token: params.authToken } : undefined,
  });
  socket.on('connect', params.onConnect);
  socket.on('disconnect', params.onDisconnect);
  socket.on('message_new', params.onMessageNew);
  socket.on('message_status', params.onMessageStatus);
  socket.on('conversation_upsert', params.onConversationUpsert);
  socket.on('error', (err) => console.error('Socket error', err));
  return socket;
}

export function subscribeToConversation(conversationId: string) {
  socket?.emit('subscribe', { conversationId });
}

export function unsubscribeFromConversation(conversationId: string) {
  socket?.emit('unsubscribe', { conversationId });
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
