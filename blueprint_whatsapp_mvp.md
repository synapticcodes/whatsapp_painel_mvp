# WhatsApp Cloud API Inbox MVP Blueprint (Netlify + Railway + Neon)

**Filename:** `blueprint_whatsapp_mvp.md`  
**Language:** English  
**Audience:** Humans + LLM agents building the system  
**Last updated:** 2026-01-08  
**Stack:**  
- Frontend: React (Vite) → Netlify (static hosting)  
- Backend: Node.js (Express) + Socket.IO → Railway  
- Database: Neon (PostgreSQL)  
- Provider: Meta WhatsApp Cloud API (Graph API)

---

## 0) Executive Summary

Build a **private “WhatsApp Web-like” inbox** for a single operator to:
- See inbound WhatsApp messages **in real time**
- Reply to users normally (text first; optional media)
- Show message delivery/read status (checks)
- Persist all conversations in **Neon Postgres** (because Cloud API does not provide chat history retrieval)

**Core integration rule:** Incoming messages arrive only via **webhooks**. There is **no API endpoint** to fetch past messages from Meta later; your DB is the source of truth for history.

---

## 1) Goals (MVP)

### 1.1 Must-have
- **Conversation list** (left sidebar): contact name/number + last message preview + unread badge
- **Chat view** (right panel): chronological messages (inbound/outbound)
- **Send text messages** to any user who messaged you (inside 24h customer service window)
- **Message status** for outbound messages: `sent → delivered → read` (best-effort using status webhooks)
- **Real-time updates**:
  - New inbound messages appear instantly
  - Outbound messages appear instantly and update status when webhook arrives
- **Persistence**:
  - Store contacts, conversations, messages, status updates
  - Provide full history from DB
- **Operator authentication** (simple, single-user)
- **Webhook security**:
  - Verify webhook challenge (GET)
  - Validate payload signature (recommended)

### 1.2 Nice-to-have (still simple)
- Reply-to-message (quote context)
- Basic media: image + document (upload from UI + show download link)

---

## 2) Non-Goals (Explicitly Out of Scope for MVP)
- Multi-agent routing / multi-operator assignment
- Automation/bots/AI
- Business-initiated templates UX beyond a basic “send template” button
- Complex media storage pipeline (S3/R2) — proxy download is enough for MVP
- Advanced moderation/compliance dashboards

---

## 3) Glossary

- **WABA**: WhatsApp Business Account
- **Phone Number ID**: identifier used in most `/messages` and `/media` endpoints
- **Graph API**: Meta’s REST API base (`https://graph.facebook.com/{version}/...`)
- **Webhook**: HTTP POST from Meta to your server with message/status events
- **Customer service window**: ~24 hours after the user’s last message (rules apply)

---

## 4) External Dependencies & Accounts Checklist

### 4.1 Meta (WhatsApp Cloud API)
You must have:
- A Meta Developer App with WhatsApp enabled
- A WABA + registered phone number
- **Permanent access token** (system user token recommended)
- `PHONE_NUMBER_ID` (required to send messages/media)
- Webhook configured to hit your Railway backend:
  - callback URL
  - verify token
  - subscribed fields: at least `messages`

### 4.2 Neon (Postgres)
- Project + database
- Connection string `DATABASE_URL`

### 4.3 Hosting
- Railway service for backend (public HTTPS)
- Netlify site for frontend

---

## 5) WhatsApp Cloud API: Endpoints You Actually Need

> You will **receive** messages via webhook only.  
> You will **send** messages using Graph API endpoints.

### 5.1 Messaging
- Send messages (text, media, templates, etc.)
  - `POST /{PHONE_NUMBER_ID}/messages`
- Mark incoming message as read
  - `POST (or PUT depending on tooling) /{PHONE_NUMBER_ID}/messages` with `{ "status":"read" ... }`

### 5.2 Media
- Upload media (for outbound media messages)
  - `POST /{PHONE_NUMBER_ID}/media` (multipart/form-data)
- Retrieve media URL (for inbound media download)
  - `GET /{MEDIA_ID}`
- Download media bytes
  - `GET {media_url}` (requires Authorization header)
- Delete media (optional)
  - `DELETE /{MEDIA_ID}`

### 5.3 Webhook subscriptions (admin/ops)
- Subscribe WABA to your app (receive webhook events)
  - `POST /{WABA_ID}/subscribed_apps`
- List subscriptions
  - `GET /{WABA_ID}/subscribed_apps`
- Unsubscribe
  - `DELETE /{WABA_ID}/subscribed_apps`
- Override callback URL (advanced; optional)

### 5.4 Phone numbers (admin/ops)
- List phone numbers in a WABA
- Get phone number by ID
- Verification flows (if you are still onboarding)
- 2-step verification setup

### 5.5 Templates (admin/ops + optional UI fallback)
- List templates
- Get template by name/ID
- Create/edit/delete templates

### 5.6 Business profile (optional UI)
- Get business profile via `GET /{PHONE_NUMBER_ID}?fields=business_profile`
- Update business profile (optional)

### 5.7 Important limitations
- No endpoint to “fetch conversation history” from WhatsApp Cloud API.
- Message delivery/read receipts are received via webhook status updates.

#### References (keep for agents)
```text
Postman official collections (Meta verified):
- Messages endpoints list: https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-fbe3952c-c67c-4a5c-941d-0be9613cbc19
- Media endpoints list: https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-93c1389b-9c0f-489a-909e-aa7f877132dc
- Webhook subscription endpoints list: https://www.postman.com/meta/whatsapp-business-platform/folder/13382743-b67e5527-170f-485c-a8e3-9d7a31ffa04f
```

---

## 6) System Architecture

### 6.1 High-level diagram (ASCII)

```text
         +------------------+                      +-----------------------+
         |   WhatsApp User  |                      |     Netlify Frontend  |
         |  (WhatsApp app)  |                      |  React Inbox UI       |
         +---------+--------+                      +-----------+-----------+
                   |                                           |
                   | inbound message                            | HTTPS + WS
                   v                                           v
         +------------------+    webhook (HTTPS POST)  +----------------------+
         | Meta WhatsApp    |-------------------------->| Railway Backend      |
         | Cloud API        |                          | Node/Express +       |
         | (Graph API)      |<--------------------------| Socket.IO            |
         +---------+--------+     send message (POST)   +----------+-----------+
                   |                                           |
                   |                                           | SQL
                   v                                           v
         +------------------+                          +----------------------+
         | Media CDN URLs   |                          | Neon Postgres        |
         | (temporary)      |                          | conversations/messages|
         +------------------+                          +----------------------+
```

### 6.2 Responsibilities
**Frontend (Netlify)**
- Render conversation list + chat
- Maintain real-time connection to backend (Socket.IO)
- Call backend REST endpoints to load history, send messages, upload files

**Backend (Railway)**
- Webhook receiver (GET verify + POST events)
- Signature verification
- Persist inbound/outbound messages in Postgres
- Send messages to WhatsApp via Graph API
- Emit events to frontend via Socket.IO
- Provide “inbox API” to frontend (conversations/messages queries)

**Database (Neon)**
- Single source of truth for history and UI state (unread, last message, etc.)

---

## 7) Data Model (Neon Postgres)

### 7.1 Design principles
- **Idempotent webhook processing**: dedupe by `wamid` (WhatsApp message ID)
- Keep schema minimal but future-proof
- Store **raw webhook payload** for debugging (optional but recommended)

### 7.2 Tables (DDL)

> Use UUIDs for internal IDs; store WhatsApp IDs as text.

```sql
-- Enable extensions (if allowed by Neon)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- CONTACTS: one row per WhatsApp user (customer)
CREATE TABLE IF NOT EXISTS contacts (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  wa_id             TEXT NOT NULL UNIQUE,           -- WhatsApp user id (phone in international format)
  display_name      TEXT,                           -- from webhook contact profile
  last_seen_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- CONVERSATIONS: one per contact (MVP is 1:1 mapping)
CREATE TABLE IF NOT EXISTS conversations (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  contact_id        UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  last_message_at   TIMESTAMPTZ,
  unread_count      INTEGER NOT NULL DEFAULT 0,
  is_open           BOOLEAN NOT NULL DEFAULT TRUE,  -- for future “close conversation”
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (contact_id)
);

-- MESSAGES: all inbound/outbound messages
CREATE TABLE IF NOT EXISTS messages (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id      UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,

  -- WhatsApp IDs
  wa_message_id        TEXT UNIQUE,                 -- "wamid...." for outbound; inbound also has id
  wa_context_message_id TEXT,                       -- if this is a reply to a message

  direction            TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
  type                 TEXT NOT NULL,               -- text, image, document, audio, etc.

  text_body            TEXT,
  media_id             TEXT,                        -- WhatsApp media id (if any)
  media_mime_type      TEXT,
  media_filename       TEXT,

  status               TEXT NOT NULL DEFAULT 'received'
                          CHECK (status IN ('received','queued','sent','delivered','read','failed')),
  error_code           TEXT,
  error_message        TEXT,

  timestamp_wa         TIMESTAMPTZ,                 -- WhatsApp timestamp
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Optional: store raw webhook events for auditing/debugging
CREATE TABLE IF NOT EXISTS webhook_events (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_type    TEXT NOT NULL,          -- inbound_message | status_update | unknown
  wa_object     TEXT,                   -- whatsapp_business_account
  payload       JSONB NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created_at
  ON messages(conversation_id, created_at);

CREATE INDEX IF NOT EXISTS idx_conversations_last_message_at
  ON conversations(last_message_at DESC);

```

### 7.3 Derived UI state
- `conversations.unread_count`: increment on inbound message; reset when operator opens chat
- `conversations.last_message_at`: updated on each inbound/outbound message insert

### 7.4 Idempotency rules
- If webhook delivers the same message twice, your DB should reject duplicates via:
  - `messages.wa_message_id UNIQUE`
- If you receive a status update for an unknown message id:
  - store it in `webhook_events` and log warning; do not crash

---

## 8) Backend (Railway) Blueprint

### 8.1 Tech choices
- Node.js 20+
- Express
- Socket.IO
- `pg` or `postgres` client (simple) OR Prisma (more overhead)
- `zod` for request validation (recommended)
- `multer` for file upload (optional media)

### 8.2 Routes (HTTP)

#### 8.2.1 Public (Meta Webhooks)
- `GET /webhook`
  - Verify webhook challenge
- `POST /webhook`
  - Receive events (messages + statuses)
  - Must respond 200 quickly (do not block on heavy operations)

#### 8.2.2 Private (Frontend API)
All private routes require operator auth (see 8.5).

- `GET /healthz`  
  - returns `200 OK` + basic status

- `GET /api/conversations`
  - returns list ordered by `last_message_at DESC`

- `GET /api/conversations/:conversationId/messages?limit=50&before=<messageId>`
  - returns message history (paged)

- `POST /api/messages`
  - send outbound message (text first)
  - body:
    ```json
    {
      "conversationId": "uuid",
      "type": "text",
      "text": "Hello!",
      "replyToMessageId": "optional uuid"
    }
    ```

- `POST /api/conversations/:conversationId/mark-read`
  - resets unread count in DB
  - optionally calls WhatsApp “mark as read” for latest inbound message

- (Optional) `POST /api/media/upload`
  - receives file and sends as WhatsApp media message

- (Optional) `GET /api/media/:mediaId/proxy`
  - backend retrieves media url from Graph API then streams bytes to browser

### 8.3 Socket.IO events (Real-time)

#### 8.3.1 Client → Server
- `auth` (initial auth token)
- `subscribe` `{ conversationId }`
- `unsubscribe` `{ conversationId }`
- `send_message` (optional alternative to REST)
  ```json
  { "conversationId":"uuid", "type":"text", "text":"...", "replyToMessageId":"uuid?" }
  ```

#### 8.3.2 Server → Client
- `conversation_upsert`
  - for updating sidebar list (last message preview, unread count)
- `message_new`
  - pushed on inbound message received OR outbound message inserted
- `message_status`
  - pushed when a status webhook updates an outbound message
- `error`
  - sent on recoverable errors

### 8.4 Webhook handling (Core logic)

#### 8.4.1 Verification (GET /webhook)
Meta calls your endpoint with query parameters.
Pseudo:
- read `hub.mode`, `hub.verify_token`, `hub.challenge`
- if `hub.verify_token === WHATSAPP_VERIFY_TOKEN`, respond `hub.challenge`
- else respond 403

#### 8.4.2 Signature validation (POST /webhook)
Meta may send `X-Hub-Signature-256: sha256=<hex>` header.
Compute:
- `expected = 'sha256=' + HMAC_SHA256(app_secret, rawBody)`
- compare timing-safe with header

**Implementation note:** you need access to the **raw body bytes** before JSON parsing.

#### 8.4.3 Inbound message processing
When webhook payload contains `value.messages[]`:
- Extract:
  - `phone_number_id` (metadata)
  - `from` (user wa_id)
  - `message.id` (wa_message_id)
  - `timestamp`
  - `type` and content (text, image, document, etc.)
  - contact name (from `contacts[0].profile.name` if present)
- Upsert `contacts` by `wa_id`
- Upsert `conversations` by `contact_id`
- Insert into `messages` with direction `inbound`
- Increment `unread_count` and update `last_message_at`
- Emit Socket.IO:
  - `message_new`
  - `conversation_upsert`

Optional: auto-mark as read after insert (only if you want)

#### 8.4.4 Status update processing
When webhook payload contains `value.statuses[]`:
- Extract:
  - `statuses[0].id` (wa_message_id of outbound message)
  - `status` in `{sent, delivered, read, failed}`
  - timestamp
  - errors (if failed)
- Find message row by `wa_message_id`
- Update `messages.status` accordingly
- Emit `message_status` event to clients

### 8.5 Operator Authentication (Simple, MVP)

Goal: prevent public access to your inbox.

**Option A (simplest): HTTP Basic Auth**
- Backend middleware checks `Authorization: Basic ...`
- Frontend uses browser basic auth prompt
- Pros: minimal code
- Cons: UX is basic, but acceptable for personal use

**Option B: Password login + JWT**
- `POST /api/auth/login` with password
- Return JWT, store in localStorage, send as `Authorization: Bearer <jwt>`
- Pros: better UX
- Cons: more code

**Pick one**. For fastest MVP, choose **Basic Auth**.

---

## 9) WhatsApp Integration Module (Backend)

Create `src/whatsapp/whatsappClient.ts` that exposes small functions.

### 9.1 Configuration
```ts
type WhatsAppConfig = {
  graphApiVersion: string;     // e.g. "v21.0" (keep configurable)
  phoneNumberId: string;
  accessToken: string;
};
```

### 9.2 Send text message
**Endpoint**
- `POST https://graph.facebook.com/{version}/{phoneNumberId}/messages`

**Payload**
```json
{
  "messaging_product": "whatsapp",
  "to": "5511999999999",
  "type": "text",
  "text": { "body": "Hello!" }
}
```

**Reply-to payload** (quote context)
```json
{
  "messaging_product": "whatsapp",
  "to": "5511999999999",
  "context": { "message_id": "wamid.INBOUND_OR_OUTBOUND_ID" },
  "type": "text",
  "text": { "body": "Replying to your message" }
}
```

### 9.3 Mark message as read
Send to the same `/messages` endpoint:
```json
{
  "messaging_product": "whatsapp",
  "status": "read",
  "message_id": "wamid.INBOUND_MESSAGE_ID"
}
```

### 9.4 Upload media
- `POST https://graph.facebook.com/{version}/{phoneNumberId}/media`
- multipart form:
  - `file` (binary)
  - `type` (mime type)
  - `messaging_product=whatsapp`

Response includes a `media_id`.

### 9.5 Send media message (image/document)
Example for image by media ID:
```json
{
  "messaging_product":"whatsapp",
  "to":"5511999999999",
  "type":"image",
  "image": { "id":"<MEDIA_ID>", "caption":"optional" }
}
```

### 9.6 Retrieve media URL + proxy download
- `GET https://graph.facebook.com/{version}/{mediaId}`
- response includes a temporary `url`
- backend then fetches `GET {url}` with Authorization and streams it to browser

### 9.7 Handling “24 hour window”
Your backend should:
- Track last inbound timestamp per conversation (from DB)
- If operator tries to send free-form text outside the window:
  - return 400 with user-friendly error: “Outside customer service window. Use a template.”
- Optionally expose `POST /api/messages/template` later.

---

## 10) Frontend (Netlify) Blueprint

### 10.1 Tech choices
- React + Vite + TypeScript
- UI: Tailwind (optional) or plain CSS
- Data fetching: fetch + React Query (optional)
- Socket: `socket.io-client`

### 10.2 Pages / UI components
- `AppShell`
  - `SidebarConversationList`
  - `ChatWindow`
    - `MessageList`
    - `Composer`

### 10.3 Frontend state (minimum)
- `conversations[]` (sidebar)
- `activeConversationId`
- `messagesByConversationId: Record<string, Message[]>`
- `socketConnected: boolean`

### 10.4 Real-time flow
1) On load:
   - fetch `/api/conversations`
   - connect socket
2) On selecting a conversation:
   - fetch `/api/conversations/:id/messages?limit=50`
   - emit `subscribe`
   - call `/api/conversations/:id/mark-read`
3) On receiving `message_new`:
   - append to the right conversation list
   - update sidebar preview/unread
4) On send:
   - optimistic UI: add message with temporary id/status `queued`
   - call `POST /api/messages`
   - replace optimistic message with stored message from server response
5) On `message_status`:
   - update status icon

### 10.5 UI status mapping (WhatsApp-like checks)
- `queued`: clock icon
- `sent`: single check
- `delivered`: double check (gray)
- `read`: double check (blue)
- `failed`: red warning icon + tooltip

---

## 11) Minimal API Contracts (Internal)

### 11.1 Conversation object (frontend-facing)
```ts
type ConversationDTO = {
  id: string;
  contact: {
    id: string;
    waId: string;
    displayName?: string;
  };
  lastMessageAt?: string;
  unreadCount: number;
  lastMessagePreview?: string;
};
```

### 11.2 Message object (frontend-facing)
```ts
type MessageDTO = {
  id: string;
  conversationId: string;
  waMessageId?: string;
  direction: "inbound" | "outbound";
  type: "text" | "image" | "document" | "audio" | "unknown";
  textBody?: string;
  mediaId?: string;
  mediaFilename?: string;
  status: "received" | "queued" | "sent" | "delivered" | "read" | "failed";
  createdAt: string;
  timestampWa?: string;
  replyToWaMessageId?: string;
};
```

### 11.3 Error format
```json
{
  "error": {
    "code": "OUTSIDE_WINDOW",
    "message": "Outside customer service window. Use a template message."
  }
}
```

---

## 12) Deployment Blueprint

### 12.1 Environment variables (Backend / Railway)
```bash
# Server
PORT=3000
NODE_ENV=production
FRONTEND_ORIGIN=https://<your-netlify-site>.netlify.app

# Auth (choose one method)
BASIC_AUTH_USER=admin
BASIC_AUTH_PASS=change-me-strong

# Neon
DATABASE_URL=postgres://...

# WhatsApp / Meta
GRAPH_API_VERSION=v21.0
WHATSAPP_ACCESS_TOKEN=<permanent token>
WHATSAPP_PHONE_NUMBER_ID=<phone_number_id>
WHATSAPP_WABA_ID=<waba_id>
WHATSAPP_VERIFY_TOKEN=<random string for webhook verify>

# Webhook security
META_APP_SECRET=<facebook app secret>   # used to validate X-Hub-Signature-256
```

### 12.2 Environment variables (Frontend / Netlify)
```bash
VITE_API_BASE_URL=https://<your-railway-backend>.up.railway.app
VITE_SOCKET_URL=https://<your-railway-backend>.up.railway.app
```

### 12.3 Railway deployment steps
1) Create Railway project from GitHub repo (backend)
2) Set env vars (above)
3) Expose port (Railway auto-detect typically)
4) Verify `GET /healthz` works publicly
5) Use Railway URL as webhook callback in Meta Developer dashboard:
   - callback: `https://<railway>/webhook`
   - verify token: same as `WHATSAPP_VERIFY_TOKEN`
   - subscribe field: `messages`

### 12.4 Netlify deployment steps
1) Create Netlify site from GitHub repo (frontend)
2) Build command: `npm run build`
3) Publish directory: `dist`
4) Set env vars
5) Ensure CORS on backend allows Netlify origin

---

## 13) Local Development Plan

### 13.1 Run locally
- Backend: `npm run dev` on `localhost:3000`
- Frontend: `npm run dev` on `localhost:5173`

### 13.2 Webhook tunneling
Use a tunnel like ngrok or Cloudflare Tunnel:
- Public URL maps to local backend `/webhook`
- Configure Meta webhook callback to that public URL for testing

### 13.3 Seed data
- No seed needed; conversations appear as messages arrive.

---

## 14) Security Checklist (MVP)

- [ ] Do not expose `WHATSAPP_ACCESS_TOKEN` to frontend
- [ ] Enable backend auth (Basic or JWT)
- [ ] Validate `X-Hub-Signature-256` when present
- [ ] Use HTTPS only (Railway/Netlify)
- [ ] CORS: allow only Netlify origin
- [ ] Rate limit `/api/messages` to prevent abuse if credentials leak
- [ ] Store minimal PII; avoid logging full message bodies in production logs

---

## 15) Observability Checklist (MVP)

- [ ] Structured logs: request id, event type, wa_message_id
- [ ] Store raw webhook payload in `webhook_events` for debugging (optional)
- [ ] `/healthz` returns DB connectivity status
- [ ] Capture and store WhatsApp API errors (status code + response body)

---

## 16) Testing Plan (Practical)

### 16.1 Unit tests
- Webhook payload parsing (messages + statuses)
- Signature verification
- DB upsert logic

### 16.2 Integration tests
- Send message → verify WhatsApp API response parsing
- Webhook message → stored in DB → emitted to socket

### 16.3 Manual E2E
- Use a real WhatsApp number to send test messages to your business number
- Confirm UI updates in real time

---

## 17) Task Breakdown (LLM-Agent Friendly)

> Each agent should only change files in its own scope and write clear commit messages.

### Agent A: Database & migrations
- [ ] Create DDL migration(s) for Neon
- [ ] Add unique constraints + indices
- [ ] Add simple DB access layer

### Agent B: Backend scaffolding
- [ ] Express app skeleton
- [ ] CORS config
- [ ] Basic Auth middleware
- [ ] Health endpoint

### Agent C: WhatsApp client module
- [ ] `sendTextMessage()`
- [ ] `markMessageRead()`
- [ ] `uploadMedia()` (optional)
- [ ] `getMediaUrl()` + `proxyDownload()` (optional)
- [ ] Robust error handling

### Agent D: Webhook receiver
- [ ] GET verification route
- [ ] POST handler with raw body support
- [ ] Signature verification
- [ ] Parse messages + statuses and persist

### Agent E: Realtime (Socket.IO)
- [ ] Socket server on backend
- [ ] Emit events for inbound/outbound/status updates
- [ ] Client subscribe/unsubscribe handling

### Agent F: Frontend UI
- [ ] Layout (sidebar + chat)
- [ ] Conversation list + message list rendering
- [ ] Message composer (send)
- [ ] Status icons
- [ ] Socket client + state updates

### Agent G: Deployment docs + env
- [ ] Railway/Netlify config docs
- [ ] Environment variable templates
- [ ] Meta webhook setup checklist

---

## 18) MVP Acceptance Criteria (Definition of Done)

- [ ] When a user sends a WhatsApp message, it appears in the web UI within ~1–2 seconds.
- [ ] Operator can reply with text and user receives it.
- [ ] Outbound messages show status updates when delivered/read (when available).
- [ ] Conversation history persists across reloads (Neon).
- [ ] UI is protected by authentication.
- [ ] Webhook verification succeeds and webhook POST returns 200 reliably.

---

## 19) Appendix: Canonical Webhook Shape (Simplified)

> Payload shapes vary by message type. Store `payload` raw in DB for safety.

```json
{
  "object": "whatsapp_business_account",
  "entry": [
    {
      "id": "<WABA_ID>",
      "changes": [
        {
          "field": "messages",
          "value": {
            "messaging_product": "whatsapp",
            "metadata": {
              "display_phone_number": "15551234567",
              "phone_number_id": "<PHONE_NUMBER_ID>"
            },
            "contacts": [
              {
                "wa_id": "5511999999999",
                "profile": { "name": "John Doe" }
              }
            ],
            "messages": [
              {
                "from": "5511999999999",
                "id": "wamid.INBOUND_ID",
                "timestamp": "1700000000",
                "type": "text",
                "text": { "body": "Hello" }
              }
            ]
          }
        }
      ]
    }
  ]
}
```

**Status update example** (simplified):
```json
{
  "object": "whatsapp_business_account",
  "entry": [
    {
      "id": "<WABA_ID>",
      "changes": [
        {
          "field": "messages",
          "value": {
            "metadata": { "phone_number_id": "<PHONE_NUMBER_ID>" },
            "statuses": [
              {
                "id": "wamid.OUTBOUND_ID",
                "status": "delivered",
                "timestamp": "1700000010",
                "recipient_id": "5511999999999"
              }
            ]
          }
        }
      ]
    }
  ]
}
```

---

## 20) Appendix: Common Errors & Handling

### Outside 24h window
- WhatsApp may reject free-form messages outside customer service window.
- Backend should detect early and return `OUTSIDE_WINDOW`.

### Token issues
- Expired/invalid token → Graph API returns 401/403.
- Backend should log, surface in UI, and avoid retry storms.

### Duplicate webhooks
- Dedupe by `wa_message_id` unique constraint.
- Always respond 200 to avoid repeated delivery loops.

---

## 21) Minimal Repo Structure (Suggested)

```text
repo/
  backend/
    src/
      index.ts
      server.ts
      routes/
        webhook.ts
        api.ts
      whatsapp/
        whatsappClient.ts
      realtime/
        socket.ts
      db/
        pool.ts
        queries.ts
      middleware/
        auth.ts
        rawBody.ts
    package.json
    tsconfig.json

  frontend/
    src/
      main.tsx
      App.tsx
      api/
        client.ts
      realtime/
        socket.ts
      components/
        SidebarConversationList.tsx
        ChatWindow.tsx
        MessageList.tsx
        Composer.tsx
    vite.config.ts
    package.json
```

---

## 22) Final Notes for Agents

- Prefer **small, deterministic modules**.
- Make all side effects explicit (DB writes, API calls, socket emits).
- Keep every payload transformation in a single well-tested place.
- Avoid “smart” abstractions. Shipping > perfection for MVP.

