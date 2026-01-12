# Frontend Instructions (React + Vite + TypeScript)

**Location:** `frontend/` directory
**Language:** TypeScript
**Framework:** React 18+ (Vite)
**Styling:** Tailwind CSS (optional) or plain CSS
**Data fetching:** `fetch` API + optional React Query
**Real-time:** `socket.io-client`

---

## Folder Structure

```
frontend/
  src/
    main.tsx                # Entry point
    App.tsx                 # Root component (layout)
    api/
      client.ts             # REST API wrapper (fetch)
    realtime/
      socket.ts             # Socket.IO client
    components/
      SidebarConversationList.tsx  # Left panel (conversation list)
      ChatWindow.tsx               # Right panel (message list + composer)
      MessageList.tsx              # Chronological messages
      Composer.tsx                 # Text input + send button
  vite.config.ts
  package.json
```

---

## Environment Variables (Netlify)

```bash
VITE_API_BASE_URL=https://<railway-backend>.up.railway.app
VITE_SOCKET_URL=https://<railway-backend>.up.railway.app
```

**Production URLs:**
- Frontend (Netlify): https://waba-frontend.netlify.app
- Backend (Railway): https://waba-frontend-production.up.railway.app

---

## State Management (Minimal)

Use React state + context (no Redux/Zustand needed for MVP).

### Global State
```ts
type State = {
  conversations: ConversationDTO[];
  messagesByConversationId: Record<string, MessageDTO[]>;
  activeConversationId: string | null;
  socketConnected: boolean;
};
```

---

## Real-Time Flow

### 1. On Load
- Fetch `GET /api/conversations`
- Connect Socket.IO client
- Listen for `conversation_upsert`, `message_new`, `message_status`

### 2. On Selecting Conversation
- Fetch `GET /api/conversations/:id/messages?limit=50`
- Emit `subscribe { conversationId }`
- Call `POST /api/conversations/:id/mark-read`
- Update `unread_count` to 0 locally

### 3. On Receiving `message_new`
- Append to `messagesByConversationId[conversationId]`
- Update sidebar preview + unread count
- Auto-scroll to bottom if user is at bottom

### 4. On Sending Message
- **Optimistic UI:** Add message with temporary ID and status `queued`
- Call `POST /api/messages`
- Replace optimistic message with server response (includes `wa_message_id`)

### 5. On Receiving `message_status`
- Find message by `wa_message_id`
- Update `status` field
- Re-render status icon (clock → single check → double check → blue double check)

---

## Components

### `SidebarConversationList.tsx`
- **Props:** `conversations: ConversationDTO[]`, `activeConversationId: string | null`, `onSelect: (id: string) => void`
- **Rendering:**
  - Sort by `lastMessageAt DESC`
  - Show contact display name (or `waId` if name missing)
  - Show last message preview (truncate to 50 chars)
  - Show unread badge if `unreadCount > 0`
  - Highlight active conversation

### `ChatWindow.tsx`
- **Props:** `conversationId: string`
- **Children:** `<MessageList />` + `<Composer />`

### `MessageList.tsx`
- **Props:** `messages: MessageDTO[]`
- **Rendering:**
  - Group by date (optional)
  - Render inbound messages on left, outbound on right
  - Show timestamp (HH:mm format)
  - Show status icon for outbound messages (see status mapping below)
  - Support reply-to context (show quoted message above if `replyToWaMessageId` present)

### `Composer.tsx`
- **Props:** `conversationId: string`, `onSend: (text: string) => void`, `onSendTemplate: (...) => void`, `templates: TemplateDTO[]`
- **UI:** Text input + send button, template picker + body params
- **Optional:** File upload button (for media messages)

---

## Status Icon Mapping (WhatsApp-like)

| Status      | Icon                        | Color |
|-------------|-----------------------------|-------|
| `queued`    | Clock icon                  | Gray  |
| `sent`      | Single checkmark            | Gray  |
| `delivered` | Double checkmark            | Gray  |
| `read`      | Double checkmark            | Blue  |
| `failed`    | Warning icon + tooltip      | Red   |

---

## API Client (`api/client.ts`)

```ts
const API_BASE = import.meta.env.VITE_API_BASE_URL;

export async function fetchConversations(): Promise<ConversationDTO[]> {
  const res = await fetch(`${API_BASE}/api/conversations`, { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to fetch conversations');
  return res.json();
}

export async function fetchMessages(conversationId: string, limit = 50): Promise<MessageDTO[]> {
  const res = await fetch(`${API_BASE}/api/conversations/${conversationId}/messages?limit=${limit}`, { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to fetch messages');
  return res.json();
}

export async function sendMessage(conversationId: string, text: string, replyToMessageId?: string): Promise<MessageDTO> {
  const res = await fetch(`${API_BASE}/api/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ conversationId, type: 'text', text, replyToMessageId }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'Failed to send message');
  }
  return res.json();
}

export async function fetchTemplates(): Promise<TemplateDTO[]> {
  const res = await fetch(`${API_BASE}/api/templates`, { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to fetch templates');
  return res.json();
}

export async function sendTemplateMessage(
  conversationId: string,
  templateName: string,
  languageCode: string,
  bodyParams?: string[]
): Promise<MessageDTO> {
  const res = await fetch(`${API_BASE}/api/messages/template`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ conversationId, templateName, languageCode, bodyParams }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'Failed to send template');
  }
  return res.json();
}

export async function markConversationRead(conversationId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/conversations/${conversationId}/mark-read`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Failed to mark as read');
}
```

---

## Socket.IO Client (`realtime/socket.ts`)

```ts
import { io, Socket } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL;

let socket: Socket | null = null;

export function connectSocket(onMessageNew: (msg: MessageDTO) => void, onMessageStatus: (update: { waMessageId: string; status: string }) => void, onConversationUpsert: (conv: ConversationDTO) => void) {
  socket = io(SOCKET_URL, { withCredentials: true });

  socket.on('connect', () => console.log('Socket connected'));
  socket.on('disconnect', () => console.log('Socket disconnected'));
  socket.on('message_new', onMessageNew);
  socket.on('message_status', onMessageStatus);
  socket.on('conversation_upsert', onConversationUpsert);
  socket.on('error', (err) => console.error('Socket error:', err));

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
```

---

## Deployment (Netlify)

1. Create Netlify site from GitHub repo
2. Build command: `npm run build`
3. Publish directory: `dist`
4. Set environment variables: `VITE_API_BASE_URL`, `VITE_SOCKET_URL`
5. Ensure backend CORS allows Netlify origin

---

## Code Standards

- **Language:** TypeScript (strict mode)
- **Style:** Prettier (2-space indent)
- **Commit messages:** `<type>: <description>` (e.g., `feat: add status icons to message list`)
- **PR expectations:** Include screenshot/video for UI changes

---

## Common Issues

### CORS errors
- Ensure backend `FRONTEND_ORIGIN` env var matches Netlify URL
- Use `credentials: 'include'` in fetch calls

### Socket not connecting
- Verify `VITE_SOCKET_URL` is correct
- Check browser console for connection errors
- Ensure Railway backend is running

### Messages not updating
- Verify Socket.IO event listeners are registered before selecting conversation
- Check backend logs for `emit` calls
