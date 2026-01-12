# CLAUDE.md

**Project:** WhatsApp Cloud API Inbox MVP
**Purpose:** Private WhatsApp inbox for single operator with real-time message handling via Meta Cloud API
**Last Updated:** 2026-01-08

---

## Project Overview

This is a full-stack TypeScript application that provides a WhatsApp Web-like inbox interface for a single operator. The system receives inbound WhatsApp messages via webhooks (Meta Cloud API provides NO history fetch endpoint), persists all conversations in Neon Postgres, and enables real-time bidirectional communication using Socket.IO.

**Critical architectural constraint:** The database is the single source of truth for message history. Meta WhatsApp Cloud API does not provide any endpoint to retrieve past messages.

**Deployment targets:**
- Frontend: Netlify (static React app)
- Backend: Railway (Node.js + Express + Socket.IO)
- Database: Neon (serverless PostgreSQL)

**Deployment URLs:**
- Frontend (Netlify): https://waba-frontend.netlify.app
- Backend (Railway): https://waba-frontend-production.up.railway.app

---

## Tech Stack & Key Dependencies

### Backend (`backend/`)
- **Runtime:** Node.js 20+
- **Framework:** Express (HTTP routes + middleware)
- **Real-time:** Socket.IO server
- **Database:** `pg` client for Neon PostgreSQL
- **Validation:** Zod (request body validation)
- **Language:** TypeScript (strict mode)

### Frontend (`frontend/`)
- **Framework:** React 18+ with Vite
- **Language:** TypeScript (strict mode)
- **Real-time:** `socket.io-client`
- **Styling:** Tailwind CSS (optional) or plain CSS
- **State:** React Context + useState (no Redux/Zustand)

### Database
- **Provider:** Neon (serverless Postgres)
- **Schema:** 4 tables (`contacts`, `conversations`, `messages`, `webhook_events`)
- **Key feature:** UUID primary keys, `wa_message_id` unique constraint for idempotency

### External APIs
- **WhatsApp Cloud API:** Meta Graph API v21.0 for sending messages and receiving webhooks

---

## Directory Structure

```
.
├── CLAUDE.md                     # This file (persistent context for Claude Code)
├── AGENTS.md                     # AI agent-specific instructions
├── GEMINI.md                     # Gemini CLI context file
├── blueprint_whatsapp_mvp.md     # Full system specification
├── DATABASE.md                   # Database schema + query patterns
├── WHATSAPP_API.md               # WhatsApp Cloud API reference
│
├── backend/
│   ├── BACKEND.md                # Backend-specific instructions
│   ├── src/
│   │   ├── index.ts              # Entry point (starts server)
│   │   ├── server.ts             # Express + Socket.IO setup
│   │   ├── routes/
│   │   │   ├── webhook.ts        # GET /webhook (verify), POST /webhook (events)
│   │   │   └── api.ts            # Private API routes (/api/conversations, /api/messages)
│   │   ├── whatsapp/
│   │   │   └── whatsappClient.ts # WhatsApp Graph API wrapper functions
│   │   ├── realtime/
│   │   │   └── socket.ts         # Socket.IO server logic
│   │   ├── db/
│   │   │   ├── pool.ts           # Postgres connection pool
│   │   │   └── queries.ts        # Database query functions (upserts, selects)
│   │   └── middleware/
│   │       ├── auth.ts           # Basic Auth or JWT middleware
│   │       └── rawBody.ts        # Preserve raw body for webhook signature validation
│   ├── migrations/
│   │   ├── 001_create_tables.sql # DDL: contacts, conversations, messages, webhook_events
│   │   └── 002_add_indices.sql   # Performance indices
│   ├── package.json
│   ├── tsconfig.json
│   └── .env.example
│
└── frontend/
    ├── FRONTEND.md               # Frontend-specific instructions
    ├── src/
    │   ├── main.tsx              # Entry point
    │   ├── App.tsx               # Root component (layout: sidebar + chat)
    │   ├── api/
    │   │   └── client.ts         # REST API wrapper (fetch)
    │   ├── realtime/
    │   │   └── socket.ts         # Socket.IO client
    │   └── components/
    │       ├── SidebarConversationList.tsx  # Left panel (conversation list)
    │       ├── ChatWindow.tsx               # Right panel (messages + composer)
    │       ├── MessageList.tsx              # Chronological message rendering
    │       └── Composer.tsx                 # Text input + send button
    ├── vite.config.ts
    ├── package.json
    └── .env.example
```

---

## Coding Standards & Conventions

### General Rules
- **TypeScript strict mode** enabled in both frontend and backend
- **Prettier** formatting: 2-space indentation, trailing commas
- **Never log secrets:** `WHATSAPP_ACCESS_TOKEN`, `META_APP_SECRET`, full message bodies (PII)
- **Read before modifying:** Always use Read tool to examine existing code before proposing changes
- **Specialized tools only:** Use Read/Edit/Write/Glob/Grep tools instead of bash cat/sed/echo

### Backend Conventions

**Module boundaries:**
- `routes/` — Express route handlers (keep thin, delegate to service layer if needed)
- `whatsapp/` — WhatsApp API client (pure functions, no side effects)
- `db/` — Database layer (parameterized queries only, no raw SQL in routes)
- `middleware/` — Express middleware (auth, logging, body parsing)
- `realtime/` — Socket.IO server (event emitters)

**Database patterns:**
- Use parameterized queries: `$1`, `$2`, etc.
- Always include `RETURNING *` in `INSERT`/`UPDATE` queries
- Handle unique constraint violations gracefully (idempotency)
- Use `ON CONFLICT (wa_message_id) DO NOTHING` for message inserts

**Webhook handling:**
- Respond 200 within 5 seconds (do not block on heavy operations)
- Preserve raw body bytes before JSON parsing (signature validation requirement)
- Store raw payload in `webhook_events` table for debugging
- Always respond 200 even on errors (avoid Meta retry storms)

**Error handling:**
- Try/catch in all async route handlers
- Store WhatsApp API errors in `messages.error_code` and `messages.error_message`
- Log with structured format: `{ request_id, wa_message_id, event_type }`

### Frontend Conventions

**Component structure:**
- Functional components with TypeScript interfaces for props
- Use React Context for global state (no prop drilling)
- Co-locate types with components (no separate types/ directory unless shared)

**State management:**
- Global state: `conversations[]`, `messagesByConversationId`, `activeConversationId`, `socketConnected`
- Use optimistic UI for sent messages (temporary ID + replace on server response)

**Real-time patterns:**
- Register Socket.IO listeners BEFORE selecting conversation
- Use `credentials: 'include'` in all fetch calls (for Basic Auth)
- Handle reconnection logic in Socket.IO client

**Status icons (WhatsApp-like):**
- `queued`: clock icon (gray)
- `sent`: single checkmark (gray)
- `delivered`: double checkmark (gray)
- `read`: double checkmark (blue)
- `failed`: warning icon (red) + tooltip

---

## Common Commands

### Backend

**Development:**
```bash
cd backend
npm install
cp .env.example .env  # Fill in environment variables
npm run dev           # Starts on localhost:3000
```

**Build & Type Check:**
```bash
npm run build         # Compile TypeScript to dist/
npm run type-check    # TypeScript compiler check (no emit)
```

**Testing:**
```bash
npm test              # Run Jest unit tests
npm run test:integration  # Integration tests
npm run test:watch    # Watch mode
```

**Linting:**
```bash
npm run lint          # ESLint + Prettier check
npm run lint:fix      # Auto-fix issues
```

**Database Migrations:**
```bash
npm run migrate:up    # Apply pending migrations
npm run migrate:down  # Rollback last migration
npm run migrate:create <name>  # Create new migration file
```

### Frontend

**Development:**
```bash
cd frontend
npm install
cp .env.example .env  # Set VITE_API_BASE_URL and VITE_SOCKET_URL
npm run dev           # Starts on localhost:5173
```

**Build:**
```bash
npm run build         # Vite build → outputs to dist/
npm run preview       # Preview production build locally
```

**Testing:**
```bash
npm test              # Run Vitest tests
npm run test:watch    # Watch mode
```

**Linting:**
```bash
npm run lint          # ESLint + Prettier check
npm run lint:fix      # Auto-fix issues
```

### Local Webhook Testing

**Expose local backend with ngrok:**
```bash
ngrok http 3000
# Copy the HTTPS URL (e.g., https://abc123.ngrok.io)
# Configure in Meta Developer Dashboard:
#   Webhook URL: https://abc123.ngrok.io/webhook
#   Verify token: same as WHATSAPP_VERIFY_TOKEN in .env
#   Subscribe to field: messages
```

---

## Workflows & Best Practices

### Adding a New API Endpoint

1. Add route handler in `backend/src/routes/api.ts` with auth middleware
2. Add database query function in `backend/src/db/queries.ts`
3. Add TypeScript types (DTOs) in same file or shared types file
4. Add unit test in `backend/src/__tests__/api.test.ts`
5. Update `BACKEND.md` to document new endpoint

### Adding a New React Component

1. Create component file in `frontend/src/components/`
2. Define TypeScript interface for props
3. Import and use in parent component
4. Add test in `frontend/src/__tests__/<ComponentName>.test.tsx`
5. Update `FRONTEND.md` if component changes state flow

### Handling Webhook Events

1. Read `WHATSAPP_API.md` for correct payload shape
2. Parse payload in `backend/src/routes/webhook.ts`
3. Upsert contacts/conversations in database
4. Insert message with `ON CONFLICT DO NOTHING` (idempotency)
5. Emit Socket.IO events: `message_new`, `conversation_upsert`
6. Always respond 200 within 5 seconds

### Database Migrations

1. Run `npm run migrate:create <name>` in backend/
2. Write DDL in new migration file (UP and DOWN)
3. Test locally: `npm run migrate:up`
4. Update `backend/src/db/queries.ts` if schema changed
5. Commit migration file

### Git Commit Workflow

**Format (Conventional Commits):**
```
<type>: <description>

[optional body]

Co-Authored-By: Claude Sonnet 4.5 <noreply@anthropic.com>
```

**Example:**
```
feat: add webhook signature validation

Implements HMAC-SHA256 signature verification using META_APP_SECRET.
Always responds 200 even on invalid signature to avoid retry storms.

Co-Authored-By: Claude Sonnet 4.5 <noreply@anthropic.com>
```

**Important rules:**
- NEVER use `git --amend` unless HEAD commit was created in this conversation AND hasn't been pushed
- NEVER push to remote unless user explicitly requests
- NEVER skip hooks (`--no-verify`) unless user explicitly requests
- DO NOT force push to main/master

---

## Custom Tools & Utilities

### WhatsApp Client (`backend/src/whatsapp/whatsappClient.ts`)

**Functions:**
- `sendTextMessage(to, text, replyToWaMessageId?)` — Send text message (optionally quote reply)
- `markMessageRead(waMessageId)` — Mark inbound message as read
- `uploadMedia(file, mimeType)` — Upload media, returns `media_id`
- `getMediaUrl(mediaId)` — Get temporary download URL
- `downloadMedia(url)` — Fetch media bytes with Authorization header

**Error handling:**
- Log full error response (status code + body) from Graph API
- Return user-friendly error messages

### Database Query Layer (`backend/src/db/queries.ts`)

**Key functions:**
- `upsertContact(waId, displayName)` — Create or update contact by `wa_id`
- `upsertConversation(contactId, lastMessageAt)` — Create or update conversation
- `insertMessage(data)` — Insert message with idempotency (`ON CONFLICT DO NOTHING`)
- `updateMessageStatus(waMessageId, status, errorCode?, errorMessage?)` — Update outbound message status
- `fetchConversations()` — Get all conversations ordered by `last_message_at DESC`
- `fetchMessages(conversationId, limit, offset)` — Get paginated message history

**Connection pooling:**
```typescript
import { Pool } from 'pg';
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,  // Neon limit for serverless
  ssl: { rejectUnauthorized: false }
});
```

---

## Architectural Notes

### Real-Time Flow

**On page load:**
1. Frontend fetches `GET /api/conversations`
2. Frontend connects Socket.IO client
3. Frontend registers listeners: `message_new`, `message_status`, `conversation_upsert`

**On conversation select:**
1. Frontend fetches `GET /api/conversations/:id/messages?limit=50`
2. Frontend emits Socket.IO `subscribe { conversationId }`
3. Frontend calls `POST /api/conversations/:id/mark-read`

**On inbound webhook (backend):**
1. Webhook POST handler validates signature
2. Parses payload (see `WHATSAPP_API.md` for shape)
3. Upserts contact + conversation
4. Inserts message with `ON CONFLICT DO NOTHING`
5. Emits Socket.IO: `message_new`, `conversation_upsert`
6. Responds 200 within 5 seconds

**On send message (frontend):**
1. Optimistic UI: add message with temporary ID, status `queued`
2. Call `POST /api/messages`
3. Backend sends to WhatsApp Graph API
4. Backend inserts message, emits `message_new`
5. Frontend replaces optimistic message with server response

**On status update webhook (backend):**
1. Parse `statuses[]` from payload
2. Find message by `wa_message_id`
3. Update `messages.status` (sent/delivered/read/failed)
4. Emit Socket.IO `message_status`

### 24-Hour Customer Service Window

WhatsApp allows free-form messages only within 24 hours after user's last inbound message. Backend must:
1. Track `last_inbound_timestamp` per conversation (from DB)
2. Calculate `now() - last_inbound_timestamp`
3. If > 24 hours, return 400 with error code `OUTSIDE_WINDOW`
4. Suggest using message templates (future feature)

### Webhook Idempotency

Meta may send duplicate webhook events. Handle with:
- `messages.wa_message_id UNIQUE` constraint
- `ON CONFLICT (wa_message_id) DO NOTHING` in INSERT
- Always respond 200 (even on duplicate) to prevent retry loops

### Security Considerations

**Webhook signature validation:**
```typescript
const signature = req.headers['x-hub-signature-256'];
const expected = 'sha256=' + crypto
  .createHmac('sha256', META_APP_SECRET)
  .update(rawBody)
  .digest('hex');

if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
  // Log warning, but still respond 200 to avoid retries
}
```

**Authentication:**
- Use Basic Auth (simplest) or JWT (better UX)
- All `/api/*` routes require auth middleware
- `/webhook` routes are public (Meta cannot authenticate)

**CORS:**
- Allow only Netlify origin in production
- Use `credentials: true` for cookies/Basic Auth

---

## Known Gotchas & Pitfalls

### Webhook Handling

❌ **DON'T block webhook response on heavy operations**
✅ **DO respond 200 within 5 seconds, process async if needed**

❌ **DON'T crash on duplicate webhooks**
✅ **DO use `ON CONFLICT DO NOTHING` and always respond 200**

❌ **DON'T parse JSON body before signature validation**
✅ **DO preserve raw body bytes with middleware**

### Database

❌ **DON'T use raw SQL in route handlers**
✅ **DO use query functions in `db/queries.ts`**

❌ **DON'T forget `RETURNING *` in INSERT/UPDATE**
✅ **DO return inserted/updated rows in same query**

❌ **DON'T ignore unique constraint violations**
✅ **DO handle gracefully (idempotency requirement)**

### WhatsApp API

❌ **DON'T send phone numbers with `+` or spaces**
✅ **DO use international format: `5511999999999`**

❌ **DON'T attempt to fetch conversation history from API**
✅ **DO understand that DB is the only source of history**

❌ **DON'T cache media download URLs indefinitely**
✅ **DO fetch immediately (URLs expire in ~5 minutes)**

### Frontend

❌ **DON'T forget `credentials: 'include'` in fetch calls**
✅ **DO include for Basic Auth to work**

❌ **DON'T register Socket.IO listeners after selecting conversation**
✅ **DO register listeners on app load (before any interaction)**

❌ **DON'T keep optimistic messages after server response**
✅ **DO replace with server response (includes `wa_message_id`)**

### Environment Variables

❌ **DON'T expose `WHATSAPP_ACCESS_TOKEN` in frontend**
✅ **DO keep all secrets in backend only**

❌ **DON'T commit `.env` files to git**
✅ **DO use `.env.example` as template**

❌ **DON'T log secrets in production**
✅ **DO redact sensitive values in logs**

---

## MVP Acceptance Criteria

The MVP is complete when:
- [ ] Inbound WhatsApp messages appear in UI within ~1-2 seconds
- [ ] Operator can reply with text and user receives it
- [ ] Outbound messages show status updates (sent → delivered → read)
- [ ] Conversation history persists across reloads
- [ ] UI is protected by authentication
- [ ] Webhook verification succeeds (GET /webhook)
- [ ] Webhook POST returns 200 reliably
- [ ] All tests pass (`npm test` in both repos)
- [ ] Linting passes (`npm run lint` in both repos)
- [ ] TypeScript compiles with no errors
- [ ] Backend deploys to Railway successfully
- [ ] Frontend deploys to Netlify successfully

---

**End of CLAUDE.md**

This file provides persistent context for Claude Code. Refer to `blueprint_whatsapp_mvp.md` for complete system specification, `AGENTS.md` for AI agent-specific workflows, and `GEMINI.md` for Gemini CLI context.
