import { useEffect, useMemo, useRef } from 'react';
import type { MessageDTO } from '../types';

type Props = {
  messages: MessageDTO[];
  onReply: (message: MessageDTO) => void;
  onLoadOlder?: () => void;
  hasMore?: boolean;
  loadingOlder?: boolean;
};

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

function formatTime(value: string) {
  const date = new Date(value);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function StatusIcon({ status }: { status: MessageDTO['status'] }) {
  if (status === 'queued') {
    return (
      <span className="status-icon" title="Queued">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M12 7v5l3 2" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      </span>
    );
  }
  if (status === 'sent') {
    return (
      <span className="status-icon" title="Sent">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M4 13l4 4L20 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      </span>
    );
  }
  if (status === 'delivered' || status === 'read') {
    return (
      <span className={`status-icon ${status}`} title={status}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M3 13l4 4L19 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path
            d="M9 13l4 4L21 5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="status-icon failed" title="Failed">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M12 3l9 16H3l9-16z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path d="M12 9v4" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="12" cy="17" r="1" fill="currentColor" />
        </svg>
      </span>
    );
  }
  return null;
}

export default function MessageList({
  messages,
  onReply,
  onLoadOlder,
  hasMore = false,
  loadingOlder = false,
}: Props) {
  const replyLookup = useMemo(() => {
    const map = new Map<string, MessageDTO>();
    messages.forEach((msg) => {
      if (msg.waMessageId) {
        map.set(msg.waMessageId, msg);
      }
    });
    return map;
  }, [messages]);

  const listRef = useRef<HTMLDivElement | null>(null);
  const stickToBottom = useRef(true);
  const pendingScrollAdjust = useRef<{ height: number; top: number } | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (pendingScrollAdjust.current) {
      const { height, top } = pendingScrollAdjust.current;
      const nextHeight = el.scrollHeight;
      el.scrollTop = top + (nextHeight - height);
      pendingScrollAdjust.current = null;
      return;
    }
    if (stickToBottom.current) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [messages]);

  return (
    <div
      className="message-list"
      ref={listRef}
      onScroll={() => {
        const el = listRef.current;
        if (!el) return;
        const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
        stickToBottom.current = distance < 120;
        if (el.scrollTop < 80 && hasMore && !loadingOlder) {
          pendingScrollAdjust.current = { height: el.scrollHeight, top: el.scrollTop };
          onLoadOlder?.();
        }
      }}
    >
      {messages.map((message) => {
        const isOutbound = message.direction === 'outbound';
        const source =
          message.source ?? (message.direction === 'inbound' ? 'inbound' : 'operator');
        const displayStatus =
          message.status === 'delivered' && source === 'operator' ? 'read' : message.status;
        const replyTarget = message.replyToWaMessageId
          ? replyLookup.get(message.replyToWaMessageId)
          : undefined;
        return (
          <div
            key={message.id}
            className={`message-row ${isOutbound ? 'outbound' : 'inbound'}`}
          >
            <div
              className={`message-bubble ${
                source === 'agent' ? 'source-agent' : source === 'operator' ? 'source-operator' : ''
              }`}
            >
              {isOutbound && (
                <span
                  className={`message-badge ${source === 'agent' ? 'agent' : 'operator'}`}
                >
                  {source === 'agent' ? 'Agente IA' : 'Operador'}
                </span>
              )}
              {replyTarget && (
                <div className="message-reply">
                  <span className="reply-label">Respondendo a</span>
                  <span className="reply-text">
                    {replyTarget.textBody || `[${replyTarget.type}]`}
                  </span>
                </div>
              )}
              {(message.type === 'text' || message.type === 'template') && (
                <p>{message.textBody}</p>
              )}
              {message.type === 'image' && message.mediaId && (
                <img
                  src={`${API_BASE}/api/media/${message.mediaId}/proxy`}
                  alt="Mídia do WhatsApp"
                />
              )}
              {message.type === 'document' && message.mediaId && (
                <a
                  className="media-link"
                  href={`${API_BASE}/api/media/${message.mediaId}/proxy`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {message.mediaFilename || 'Baixar documento'}
                </a>
              )}
              {message.type !== 'text' &&
                message.type !== 'image' &&
                message.type !== 'document' && <p>[{message.type}]</p>}
              <div className="message-meta">
                <span className="message-time">{formatTime(message.createdAt)}</span>
                {isOutbound && <StatusIcon status={displayStatus} />}
                <button
                  className="reply-button"
                  type="button"
                  onClick={() => onReply(message)}
                  disabled={!message.waMessageId}
                >
                  Responder
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
