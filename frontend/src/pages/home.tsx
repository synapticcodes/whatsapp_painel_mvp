import { useEffect, useMemo, useRef, useState } from 'react';
import {
  RedirectToSignIn,
  SignedIn,
  UserButton,
  useAuthenticate,
} from '@neondatabase/neon-js/auth/react/ui';
import SidebarConversationList from '../components/SidebarConversationList';
import ChatWindow from '../components/ChatWindow';
import {
  fetchConversations,
  fetchFolders,
  fetchMessages,
  markConversationRead,
  sendMessage,
  sendTemplateMessage,
  fetchTemplates,
  addConversationToFolder,
  removeConversationFromFolder,
  signOut,
  uploadMedia,
  setAuthToken,
} from '../api/client';
import {
  connectSocket,
  disconnectSocket,
  subscribeToConversation,
  unsubscribeFromConversation,
} from '../realtime/socket';
import type { ConversationDTO, FolderDTO, MessageDTO, TemplateDTO } from '../types';

function sortConversations(list: ConversationDTO[]) {
  return [...list].sort((a, b) => {
    const aTime = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
    const bTime = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
    return bTime - aTime;
  });
}

function buildPreview(message: MessageDTO) {
  if ((message.type === 'text' || message.type === 'template') && message.textBody) {
    return message.textBody.length > 50
      ? `${message.textBody.slice(0, 50)}...`
      : message.textBody;
  }
  if (message.type === 'image') return '[imagem]';
  if (message.type === 'document') return '[documento]';
  return `[${message.type}]`;
}

export function Home() {
  const { data: authData } = useAuthenticate();
  const [conversations, setConversations] = useState<ConversationDTO[]>([]);
  const [messagesByConversationId, setMessagesByConversationId] = useState<
    Record<string, MessageDTO[]>
  >({});
  const [hasMoreByConversationId, setHasMoreByConversationId] = useState<
    Record<string, boolean>
  >({});
  const [loadingOlderByConversationId, setLoadingOlderByConversationId] = useState<
    Record<string, boolean>
  >({});
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageDTO | undefined>(undefined);
  const [templates, setTemplates] = useState<TemplateDTO[]>([]);
  const [folders, setFolders] = useState<FolderDTO[]>([]);
  const [activeFolderSlug, setActiveFolderSlug] = useState<string | null>(null);
  const activeConversationRef = useRef<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const pageSize = 50;
  const defaultFolders: FolderDTO[] = [
    { id: 'approved', slug: 'approved', name: 'Aprovados' },
    { id: 'rejected', slug: 'rejected', name: 'Rejeitados' },
  ];

  useEffect(() => {
    activeConversationRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    let mounted = true;
    const token = authData?.session?.token;
    authTokenRef.current = token || null;
    setAuthToken(token || null);
    if (mounted) {
      setAuthReady(Boolean(token));
    }
    return () => {
      mounted = false;
    };
  }, [authData]);

  useEffect(() => {
    if (!authReady) {
      return;
    }
    connectSocket({
      authToken: authTokenRef.current,
      onConnect: () => {
        setSocketConnected(true);
        const current = activeConversationRef.current;
        if (current) {
          subscribeToConversation(current);
        }
      },
      onDisconnect: () => setSocketConnected(false),
      onConversationUpsert: (conversation) => {
        setConversations((prev) => {
          const index = prev.findIndex((item) => item.id === conversation.id);
          const next = [...prev];
          if (index >= 0) {
            next[index] = conversation;
          } else {
            next.push(conversation);
          }
          return sortConversations(next);
        });
      },
      onMessageNew: (message) => {
        setMessagesByConversationId((prev) => {
          const list = prev[message.conversationId] || [];
          if (
            message.waMessageId &&
            list.some((item) => item.waMessageId === message.waMessageId)
          ) {
            return prev;
          }
          return {
            ...prev,
            [message.conversationId]: [...list, message],
          };
        });

        setConversations((prev) => {
          const index = prev.findIndex((item) => item.id === message.conversationId);
          if (index === -1) {
            return prev;
          }
          const updated = { ...prev[index] };
          updated.lastMessageAt = message.createdAt;
          updated.lastMessagePreview = buildPreview(message);
          if (message.direction === 'inbound') {
            updated.unreadCount =
              activeConversationRef.current === message.conversationId
                ? 0
                : updated.unreadCount + 1;
          }
          const next = [...prev];
          next[index] = updated;
          return sortConversations(next);
        });

        if (message.direction === 'inbound' && activeConversationRef.current === message.conversationId) {
          markConversationRead(message.conversationId).catch(() => {});
        }
      },
      onMessageStatus: (update) => {
        const nextStatus = ['queued', 'sent', 'delivered', 'read', 'failed'].includes(
          update.status
        )
          ? (update.status as MessageDTO['status'])
          : 'failed';
        setMessagesByConversationId((prev) => {
          const next: Record<string, MessageDTO[]> = {};
          for (const [conversationId, list] of Object.entries(prev)) {
            next[conversationId] = list.map((message) => {
              if (message.waMessageId === update.waMessageId) {
                return { ...message, status: nextStatus };
              }
              return message;
            });
          }
          return next;
        });
      },
    });

    return () => {
      disconnectSocket();
    };
  }, [authReady]);

  useEffect(() => {
    if (!authReady) {
      return;
    }
    let mounted = true;
    fetchConversations()
      .then((data) => {
        if (!mounted) return;
        setConversations(sortConversations(data));
        if (!activeConversationRef.current && data[0]) {
          handleSelectConversation(data[0].id);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setConversations([]);
      });
    return () => {
      mounted = false;
    };
  }, [authReady]);

  useEffect(() => {
    if (!authReady) {
      return;
    }
    let mounted = true;
    fetchTemplates()
      .then((data) => {
        if (!mounted) return;
        setTemplates(data);
      })
      .catch(() => {
        if (!mounted) return;
        setTemplates([]);
      });
    return () => {
      mounted = false;
    };
  }, [authReady]);

  useEffect(() => {
    if (!authReady) {
      return;
    }
    let mounted = true;
    fetchFolders()
      .then((data) => {
        if (!mounted) return;
        setFolders(data.length ? data : defaultFolders);
      })
      .catch(() => {
        if (!mounted) return;
        setFolders(defaultFolders);
      });
    return () => {
      mounted = false;
    };
  }, [authReady]);

  async function handleSelectConversation(conversationId: string) {
    if (activeConversationRef.current) {
      unsubscribeFromConversation(activeConversationRef.current);
    }
    setActiveConversationId(conversationId);
    subscribeToConversation(conversationId);
    setReplyTo(undefined);

    try {
      const messages = await fetchMessages(conversationId, pageSize);
      setMessagesByConversationId((prev) => ({
        ...prev,
        [conversationId]: messages,
      }));
      setHasMoreByConversationId((prev) => ({
        ...prev,
        [conversationId]: messages.length === pageSize,
      }));
      setLoadingOlderByConversationId((prev) => ({
        ...prev,
        [conversationId]: false,
      }));
    } catch {
      setMessagesByConversationId((prev) => ({
        ...prev,
        [conversationId]: [],
      }));
      setHasMoreByConversationId((prev) => ({
        ...prev,
        [conversationId]: false,
      }));
      setLoadingOlderByConversationId((prev) => ({
        ...prev,
        [conversationId]: false,
      }));
    }

    try {
      await markConversationRead(conversationId);
      setConversations((prev) => {
        const next = prev.map((conv) =>
          conv.id === conversationId ? { ...conv, unreadCount: 0 } : conv
        );
        return sortConversations(next);
      });
    } catch {
      // no-op
    }
  }

  const activeConversation = useMemo(() => {
    return conversations.find((conv) => conv.id === activeConversationId) || null;
  }, [conversations, activeConversationId]);

  function isConversationInFolder(conversation: ConversationDTO, slug: string) {
    const manual = conversation.folders?.includes(slug) ?? false;
    const excluded = conversation.excludedFolders?.includes(slug) ?? false;
    const status = conversation.contact.candidate?.status?.trim().toLowerCase();
    const auto = status === slug;
    return manual || (auto && !excluded);
  }

  const filteredConversations = useMemo(() => {
    if (!activeFolderSlug) {
      return conversations;
    }
    return conversations.filter((conv) => isConversationInFolder(conv, activeFolderSlug));
  }, [conversations, activeFolderSlug]);

  const activeMessages = useMemo(() => {
    if (!activeConversationId) return [];
    return messagesByConversationId[activeConversationId] || [];
  }, [messagesByConversationId, activeConversationId]);

  async function handleLoadOlder(conversationId: string) {
    if (loadingOlderByConversationId[conversationId]) {
      return;
    }
    if (hasMoreByConversationId[conversationId] === false) {
      return;
    }
    const current = messagesByConversationId[conversationId] || [];
    if (!current.length) {
      return;
    }
    const beforeMessageId = current[0].id;
    setLoadingOlderByConversationId((prev) => ({ ...prev, [conversationId]: true }));
    try {
      const older = await fetchMessages(conversationId, pageSize, beforeMessageId);
      setMessagesByConversationId((prev) => {
        const existing = prev[conversationId] || [];
        const existingIds = new Set(existing.map((msg) => msg.id));
        const filteredOlder = older.filter((msg) => !existingIds.has(msg.id));
        if (!filteredOlder.length) {
          return prev;
        }
        return {
          ...prev,
          [conversationId]: [...filteredOlder, ...existing],
        };
      });
      setHasMoreByConversationId((prev) => ({
        ...prev,
        [conversationId]: older.length === pageSize,
      }));
    } catch {
      // no-op
    } finally {
      setLoadingOlderByConversationId((prev) => ({ ...prev, [conversationId]: false }));
    }
  }

  async function handleSend(text: string) {
    if (!activeConversationId) return;
    const tempId = `tmp-${Date.now()}`;
    const optimistic: MessageDTO = {
      id: tempId,
      conversationId: activeConversationId,
      direction: 'outbound',
      source: 'operator',
      type: 'text',
      textBody: text,
      status: 'queued',
      createdAt: new Date().toISOString(),
      replyToWaMessageId: replyTo?.waMessageId,
    };

    setMessagesByConversationId((prev) => ({
      ...prev,
      [activeConversationId]: [...(prev[activeConversationId] || []), optimistic],
    }));

    try {
      const saved = await sendMessage({
        conversationId: activeConversationId,
        text,
        replyToMessageId: replyTo?.id,
      });
      setMessagesByConversationId((prev) => {
        const list = prev[activeConversationId] || [];
        const filtered = list.filter(
          (msg) => msg.id !== tempId && msg.waMessageId !== saved.waMessageId
        );
        return { ...prev, [activeConversationId]: [...filtered, saved] };
      });
      setReplyTo(undefined);
    } catch {
      setMessagesByConversationId((prev) => {
        const list = prev[activeConversationId] || [];
        const updated = list.map((msg) =>
          msg.id === tempId ? { ...msg, status: 'failed' } : msg
        );
        return { ...prev, [activeConversationId]: updated };
      });
    }
  }

  async function handleSendTemplate(params: {
    templateName: string;
    languageCode: string;
    bodyParams?: string[];
  }) {
    if (!activeConversationId) return;
    const tempId = `tmp-template-${Date.now()}`;
    const optimistic: MessageDTO = {
      id: tempId,
      conversationId: activeConversationId,
      direction: 'outbound',
      source: 'operator',
      type: 'template',
      textBody: `Modelo: ${params.templateName}`,
      status: 'queued',
      createdAt: new Date().toISOString(),
    };

    setMessagesByConversationId((prev) => ({
      ...prev,
      [activeConversationId]: [...(prev[activeConversationId] || []), optimistic],
    }));

    try {
      const saved = await sendTemplateMessage({
        conversationId: activeConversationId,
        templateName: params.templateName,
        languageCode: params.languageCode,
        bodyParams: params.bodyParams,
      });
      setMessagesByConversationId((prev) => {
        const list = prev[activeConversationId] || [];
        const filtered = list.filter(
          (msg) => msg.id !== tempId && msg.waMessageId !== saved.waMessageId
        );
        return { ...prev, [activeConversationId]: [...filtered, saved] };
      });
    } catch {
      setMessagesByConversationId((prev) => {
        const list = prev[activeConversationId] || [];
        const updated = list.map((msg) =>
          msg.id === tempId ? { ...msg, status: 'failed' } : msg
        );
        return { ...prev, [activeConversationId]: updated };
      });
    }
  }

  async function handleUploadMedia(file: File) {
    if (!activeConversationId) return;
    const tempId = `tmp-media-${Date.now()}`;
    const mediaType = file.type.startsWith('image/') ? 'image' : 'document';
    const optimistic: MessageDTO = {
      id: tempId,
      conversationId: activeConversationId,
      direction: 'outbound',
      source: 'operator',
      type: mediaType,
      mediaFilename: file.name,
      status: 'queued',
      createdAt: new Date().toISOString(),
    };

    setMessagesByConversationId((prev) => ({
      ...prev,
      [activeConversationId]: [...(prev[activeConversationId] || []), optimistic],
    }));

    try {
      const saved = await uploadMedia({
        conversationId: activeConversationId,
        type: mediaType,
        file,
      });
      setMessagesByConversationId((prev) => {
        const list = prev[activeConversationId] || [];
        const filtered = list.filter(
          (msg) => msg.id !== tempId && msg.waMessageId !== saved.waMessageId
        );
        return { ...prev, [activeConversationId]: [...filtered, saved] };
      });
    } catch {
      setMessagesByConversationId((prev) => {
        const list = prev[activeConversationId] || [];
        const updated = list.map((msg) =>
          msg.id === tempId ? { ...msg, status: 'failed' } : msg
        );
        return { ...prev, [activeConversationId]: updated };
      });
    }
  }

  async function handleAddToFolder(folderSlug: string) {
    if (!activeConversationId) return;
    try {
      await addConversationToFolder({
        conversationId: activeConversationId,
        folderSlug,
      });
    } catch {
      // no-op
    }
  }

  async function handleRemoveFromFolder(folderSlug: string) {
    if (!activeConversationId) return;
    try {
      await removeConversationFromFolder({
        conversationId: activeConversationId,
        folderSlug,
      });
    } catch {
      // no-op
    }
  }

  async function handleSignOut() {
    try {
      await signOut();
    } finally {
      setAuthToken(null);
      window.location.href = '/auth/sign-in';
    }
  }

  return (
    <>
      <SignedIn>
        <div className="app">
          <div className="shell">
            <SidebarConversationList
              conversations={sortConversations(filteredConversations)}
              activeConversationId={activeConversationId}
              onSelect={handleSelectConversation}
              folders={folders}
              activeFolderSlug={activeFolderSlug}
              onSelectFolder={(slug) => {
                setActiveFolderSlug(slug);
                if (slug && activeConversationId) {
                  setActiveConversationId(null);
                }
              }}
            />
            <ChatWindow
              conversation={activeConversation}
              messages={activeMessages}
              onSend={handleSend}
              onSendTemplate={handleSendTemplate}
              onReply={(message) => setReplyTo(message)}
              onLoadOlder={
                activeConversationId
                  ? () => handleLoadOlder(activeConversationId)
                  : undefined
              }
              hasMoreMessages={
                activeConversationId ? hasMoreByConversationId[activeConversationId] : false
              }
              loadingOlder={
                activeConversationId
                  ? loadingOlderByConversationId[activeConversationId]
                  : false
              }
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(undefined)}
              onUploadMedia={handleUploadMedia}
              templates={templates}
              folders={folders}
              onAddToFolder={handleAddToFolder}
              onRemoveFromFolder={handleRemoveFromFolder}
            />
          </div>
          <div className="status-pill">
            <span className={`dot ${socketConnected ? 'live' : ''}`} />
            {socketConnected ? 'Tempo real conectado' : 'Desconectado'}
            <button type="button" className="logout-button" onClick={handleSignOut}>
              Sair
            </button>
            <div className="user-pill">
              <UserButton size="icon" />
            </div>
          </div>
        </div>
      </SignedIn>
      <RedirectToSignIn />
    </>
  );
}
