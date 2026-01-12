import type { ConversationDTO, FolderDTO, MessageDTO, TemplateDTO } from '../types';
import MessageList from './MessageList';
import Composer from './Composer';

type Props = {
  conversation: ConversationDTO | null;
  messages: MessageDTO[];
  onSend: (text: string) => void;
  onSendTemplate: (params: {
    templateName: string;
    languageCode: string;
    bodyParams?: string[];
  }) => void;
  onReply: (message: MessageDTO) => void;
  onLoadOlder?: () => void;
  hasMoreMessages?: boolean;
  loadingOlder?: boolean;
  replyTo?: MessageDTO;
  onCancelReply: () => void;
  onUploadMedia: (file: File) => void;
  templates: TemplateDTO[];
  folders: FolderDTO[];
  onAddToFolder: (slug: string) => void;
  onRemoveFromFolder: (slug: string) => void;
};

export default function ChatWindow({
  conversation,
  messages,
  onSend,
  onSendTemplate,
  onReply,
  onLoadOlder,
  hasMoreMessages,
  loadingOlder,
  replyTo,
  onCancelReply,
  onUploadMedia,
  templates,
  folders,
  onAddToFolder,
  onRemoveFromFolder,
}: Props) {
  if (!conversation) {
    return (
      <section className="chat-window empty">
        <div className="empty-state">
          <h2>Selecione uma conversa</h2>
          <p>Escolha um contato para ver o histórico de mensagens.</p>
        </div>
      </section>
    );
  }

  const displayName = conversation.contact.displayName || conversation.contact.waId;
  const candidate = conversation.contact.candidate;
  const candidateDetails = candidate
    ? [
        candidate.leadNome ? `Lead: ${candidate.leadNome}` : null,
        candidate.stage ? `Etapa: ${candidate.stage}` : null,
        candidate.status ? `Status: ${candidate.status}` : null,
        typeof candidate.scoreTotal === 'number' ? `Pontuação: ${candidate.scoreTotal}` : null,
        candidate.hardFail ? 'Falha crítica' : null,
      ].filter(Boolean)
    : [];
  const status = conversation.contact.candidate?.status?.toLowerCase();
  const manualFolders = new Set(conversation.folders || []);
  const excludedFolders = new Set(conversation.excludedFolders || []);

  return (
    <section className="chat-window">
      <div className="chat-header">
        <div>
          <p className="eyebrow">Conversando com</p>
          <h2>{displayName}</h2>
          {candidateDetails.length > 0 && (
            <div className="candidate-meta">{candidateDetails.join(' · ')}</div>
          )}
        </div>
        <div className="folder-actions">
          {folders.map((folder) => {
            const autoAssigned = status === folder.slug && !excludedFolders.has(folder.slug);
            const assigned = manualFolders.has(folder.slug) || autoAssigned;
            return (
              <button
                key={folder.id}
                type="button"
                className={`folder-toggle ${assigned ? 'active' : ''}`}
                onClick={() =>
                  assigned ? onRemoveFromFolder(folder.slug) : onAddToFolder(folder.slug)
                }
              >
                {assigned ? `Remover de ${folder.name}` : `Adicionar em ${folder.name}`}
              </button>
            );
          })}
        </div>
      </div>
      <MessageList
        messages={messages}
        onReply={onReply}
        onLoadOlder={onLoadOlder}
        hasMore={hasMoreMessages}
        loadingOlder={loadingOlder}
      />
      <Composer
        onSend={onSend}
        onSendTemplate={onSendTemplate}
        onUploadMedia={onUploadMedia}
        replyTo={replyTo}
        onCancelReply={onCancelReply}
        templates={templates}
      />
    </section>
  );
}
