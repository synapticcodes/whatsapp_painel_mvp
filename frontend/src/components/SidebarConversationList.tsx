import type { ConversationDTO, FolderDTO } from '../types';

type Props = {
  conversations: ConversationDTO[];
  activeConversationId: string | null;
  onSelect: (id: string) => void;
  folders: FolderDTO[];
  activeFolderSlug: string | null;
  onSelectFolder: (slug: string | null) => void;
};

function formatTime(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function SidebarConversationList({
  conversations,
  activeConversationId,
  onSelect,
  folders,
  activeFolderSlug,
  onSelectFolder,
}: Props) {
  function getPreviewText(conversation: ConversationDTO) {
    if (conversation.lastMessagePreview) {
      return conversation.lastMessagePreview;
    }
    if (conversation.contact.candidate?.stage) {
      return `Etapa: ${conversation.contact.candidate.stage}`;
    }
    return 'Sem mensagens ainda';
  }

  function renderCandidateMeta(conversation: ConversationDTO) {
    const candidate = conversation.contact.candidate;
    if (!candidate) {
      return null;
    }
    const items = [
      candidate.idConversa ? `Telefone: ${candidate.idConversa}` : null,
      candidate.leadNome ? `Lead: ${candidate.leadNome}` : null,
      typeof candidate.scoreTotal === 'number' ? `Pontuação: ${candidate.scoreTotal}` : null,
      candidate.status ? `Status: ${candidate.status}` : null,
      candidate.aiDisabled ? 'IA desativada' : null,
    ].filter(Boolean);
    if (!items.length) {
      return null;
    }
    return <div className="conversation-candidate">{items.join(' · ')}</div>;
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div>
          <p className="eyebrow">Caixa Privada</p>
          <h1>Conversas</h1>
        </div>
      </div>
      <div className="folder-strip">
        <button
          type="button"
          className={`folder-chip ${activeFolderSlug === null ? 'active' : ''}`}
          onClick={() => onSelectFolder(null)}
        >
          Todas
        </button>
        {folders.map((folder) => (
          <button
            key={folder.id}
            type="button"
            className={`folder-chip ${activeFolderSlug === folder.slug ? 'active' : ''}`}
            onClick={() => onSelectFolder(folder.slug)}
          >
            {folder.name}
          </button>
        ))}
      </div>
      <div className="sidebar-list">
        {conversations.length === 0 ? (
          <div className="sidebar-empty">Nenhuma conversa ainda.</div>
        ) : (
          conversations.map((conv) => {
            const isActive = conv.id === activeConversationId;
            const displayName = conv.contact.displayName || conv.contact.waId;
            return (
              <button
                key={conv.id}
                className={`conversation-item ${isActive ? 'active' : ''}`}
                onClick={() => onSelect(conv.id)}
                type="button"
              >
                <div className="conversation-meta">
                  <div className="conversation-title">{displayName}</div>
                  <div className="conversation-time">{formatTime(conv.lastMessageAt)}</div>
                </div>
                <div className="conversation-preview">
                  <span>{getPreviewText(conv)}</span>
                  {conv.unreadCount > 0 && (
                    <span className="unread-badge">{conv.unreadCount}</span>
                  )}
                </div>
                {renderCandidateMeta(conv)}
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
