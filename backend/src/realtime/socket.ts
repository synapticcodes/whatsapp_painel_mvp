import { Server } from 'socket.io';
import type { Server as HttpServer } from 'http';
import { verifyNeonJwt, verifyNeonSessionToken } from '../middleware/neonAuth';
import { logInfo, logWarn } from '../utils/logger';
import type { ConversationDTO, MessageDTO } from '../types';

let io: Server | null = null;

export function initSocket(server: HttpServer) {
  const origin = process.env.FRONTEND_ORIGIN;
  io = new Server(server, {
    cors: {
      origin: origin || true,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const authHeader = socket.handshake.headers.authorization;
    const token = socket.handshake.auth?.token;
    const headerToCheck = authHeader || (token ? `Bearer ${token}` : undefined);
    if (!headerToCheck || !headerToCheck.startsWith('Bearer ')) {
      logWarn({
        event_type: 'socket_auth_failed',
        socket_id: socket.id,
      });
      return next(new Error('Unauthorized'));
    }
    try {
      const token = headerToCheck.slice(7);
      try {
        await verifyNeonJwt(token);
      } catch {
        await verifyNeonSessionToken(token);
      }
      return next();
    } catch {
      logWarn({
        event_type: 'socket_auth_failed',
        socket_id: socket.id,
      });
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    logInfo({ event_type: 'socket_connected', socket_id: socket.id });

    socket.on('subscribe', (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) {
        return;
      }
      socket.join(payload.conversationId);
    });

    socket.on('unsubscribe', (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) {
        return;
      }
      socket.leave(payload.conversationId);
    });

    socket.on('disconnect', () => {
      logInfo({ event_type: 'socket_disconnected', socket_id: socket.id });
    });
  });

  return io;
}

export function emitConversationUpsert(conversation: ConversationDTO) {
  io?.emit('conversation_upsert', conversation);
}

export function emitMessageNew(conversationId: string, message: MessageDTO) {
  io?.to(conversationId).emit('message_new', message);
}

export function emitMessageStatus(
  conversationId: string,
  payload: {
    waMessageId: string;
    status: string;
    timestamp?: string;
    errorCode?: string;
    errorMessage?: string;
  }
) {
  io?.to(conversationId).emit('message_status', payload);
}
