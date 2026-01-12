# GEMINI.md

**Project:** WhatsApp Cloud API Inbox MVP
**Stack:** React (Vite) + Node.js (Express) + Socket.IO + Neon PostgreSQL + Meta WhatsApp Cloud API
**Target Deployment:** Netlify (frontend) + Railway (backend)
**Last Updated:** 2026-01-08

**Deployment URLs:**
- Frontend (Netlify): https://waba-frontend.netlify.app
- Backend (Railway): https://waba-frontend-production.up.railway.app

---

## How to Use This Context File

This `GEMINI.md` file lives at the **project root** and provides instructions for building and maintaining the WhatsApp inbox MVP. Gemini CLI automatically loads context files from:

1. **Global:** `~/.gemini/GEMINI.md` (your personal defaults)
2. **Project root + ancestors:** Searches from current working directory up to `.git`
3. **Subdirectories:** Loads `GEMINI.md` files found below CWD (respecting `.gitignore` and `.geminiignore`)

All context files are concatenated and sent with every prompt. The CLI footer shows how many files were loaded.

### Memory Commands
- `/memory show` — view full concatenated context
- `/memory refresh` — re-scan and reload context files
- `/memory add <text>` — append to global `~/.gemini/GEMINI.md`

### Modular Context (Imports)
This root file imports specialized instructions from subdirectories:

```markdown
@./backend/BACKEND.md
@./frontend/FRONTEND.md
@./DATABASE.md
@./WHATSAPP_API.md
```

You MUST create these files in the specified locations with the content provided below.

---

## Project Summary

Build a **private WhatsApp inbox** (single operator) to:
- Receive inbound WhatsApp messages in real time via webhooks
- Reply to users with text (and optionally media)
- Show message delivery/read status (checkmarks)
- Persist all conversations in **Neon Postgres** (Meta Cloud API does NOT provide chat history retrieval)

**Core rule:** Incoming messages arrive ONLY via webhooks. There is NO API endpoint to fetch past messages from Meta. Your database is the single source of truth for history.

---

## Do/Don't Checklist

### ✅ DO
- **Read files before modifying.** NEVER propose changes to code you haven't read.
- **Use specialized tools.** Use Read/Edit/Write instead of cat/sed/echo in bash.
- **Validate webhook signatures** using `X-Hub-Signature-256` and `META_APP_SECRET`.
- **Deduplicate messages** using `wa_message_id` unique constraint.
- **Respond 200 quickly** to webhook POSTs (do not block on heavy operations).
- **Store raw webhook payloads** in `webhook_events` table for debugging.
- **Mark todos as completed immediately** after finishing each task (do not batch).
- **Use TodoWrite** for multi-step tasks (3+ distinct steps).
- **Ask questions** via AskUserQuestion when requirements are unclear.
- **Enforce 24-hour window** for free-form messages (detect early; suggest templates if outside window).
- **Use HTTPS only** (Railway/Netlify enforce this).
- **Enable CORS** for Netlify origin only.
- **Hide secrets** from frontend (never expose `WHATSAPP_ACCESS_TOKEN` client-side).

### ❌ DON'T
- **Don't guess URLs** unless they are for programming help.
- **Don't create files unnecessarily.** Prefer editing existing files.
- **Don't over-engineer.** No features beyond what's requested. No premature abstractions.
- **Don't add comments/docstrings** to code you didn't change.
- **Don't add error handling** for scenarios that can't happen (trust internal code/framework guarantees).
- **Don't use git --amend** unless HEAD commit was created by you AND hasn't been pushed.
- **Don't commit changes** unless user explicitly asks.
- **Don't use bash for file operations.** Use Read/Edit/Write/Glob/Grep tools instead.
- **Don't log full message bodies** in production (PII concerns).
- **Don't expose admin operations** (template creation, WABA subscription changes) via the inbox UI.
- **Don't attempt to "fetch conversation history"** from WhatsApp Cloud API—it doesn't exist.

---

## Operational Workflow

When asked to implement or modify this system, follow these steps:

### Phase 1: Planning & Context Gathering
1. **Read the blueprint** (this file and imports).
2. **Use TodoWrite** to create a task list if the work involves 3+ steps.
3. **Use EnterPlanMode** if:
   - Adding a new feature with multiple valid approaches
   - Making architectural decisions
   - Modifying 3+ files
   - Requirements are unclear
4. **Use AskUserQuestion** to clarify requirements BEFORE implementing.

### Phase 2: Database Setup
1. Create/modify migration files in `backend/migrations/`.
2. Apply DDL (tables: `contacts`, `conversations`, `messages`, `webhook_events`).
3. Ensure unique constraints and indices are present (see `DATABASE.md`).

### Phase 3: Backend Implementation
1. **Webhook receiver** (`routes/webhook.ts`):
   - GET route for verification
   - POST route with raw body middleware for signature validation
   - Parse inbound messages and status updates
   - Dedupe by `wa_message_id`
   - Persist to DB
   - Emit Socket.IO events
2. **WhatsApp client** (`whatsapp/whatsappClient.ts`):
   - `sendTextMessage(to, text, replyToWaMessageId?)`
   - `markMessageRead(waMessageId)`
   - `uploadMedia(file)` (optional)
   - `getMediaUrl(mediaId)` + proxy download (optional)
3. **Private API routes** (`routes/api.ts`):
   - `GET /api/conversations` (sidebar list)
   - `GET /api/conversations/:id/messages` (paged history)
   - `POST /api/messages` (send outbound)
   - `POST /api/conversations/:id/mark-read` (reset unread count)
4. **Real-time** (`realtime/socket.ts`):
   - Socket.IO server
   - Emit `conversation_upsert`, `message_new`, `message_status`
   - Handle client `subscribe`/`unsubscribe`
5. **Auth middleware** (`middleware/auth.ts`):
   - Basic Auth (simplest) or JWT (better UX)

### Phase 4: Frontend Implementation
1. **Socket client** (`realtime/socket.ts`):
   - Connect on load
   - Subscribe to active conversation
   - Listen for `message_new`, `message_status`, `conversation_upsert`
2. **UI components**:
   - `SidebarConversationList.tsx` (left panel, sorted by `last_message_at DESC`)
   - `ChatWindow.tsx` (right panel, message list + composer)
   - `MessageList.tsx` (chronological messages, status icons)
   - `Composer.tsx` (text input, send button, optional file upload)
3. **API client** (`api/client.ts`):
   - Fetch conversations/messages
   - Send messages
   - Mark conversations as read

### Phase 5: Deployment
1. **Railway (backend)**:
   - Set environment variables (see `BACKEND.md`)
   - Expose `/webhook` endpoint
   - Verify `/healthz` works publicly
   - Configure Meta webhook in Developer dashboard
2. **Netlify (frontend)**:
   - Build command: `npm run build`
   - Publish directory: `dist`
   - Set `VITE_API_BASE_URL` and `VITE_SOCKET_URL`
3. **Meta webhook setup**:
   - Callback URL: `https://<railway>/webhook`
   - Verify token: matches `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to field: `messages`

### Phase 6: Testing
1. **Unit tests**: Webhook parsing, signature verification, DB upsert logic.
2. **Integration tests**: Send message → parse response; webhook → DB → socket emit.
3. **Manual E2E**: Send real WhatsApp message to business number; confirm UI updates in real time.

---

## MVP Acceptance Criteria

- [ ] Inbound WhatsApp messages appear in UI within ~1–2 seconds
- [ ] Operator can reply with text; user receives it
- [ ] Outbound messages show status updates (sent → delivered → read)
- [ ] Conversation history persists across reloads
- [ ] UI is protected by authentication
- [ ] Webhook verification succeeds; POST returns 200 reliably

---

## Security Requirements

- MUST NOT expose `WHATSAPP_ACCESS_TOKEN` to frontend
- MUST enable backend auth (Basic or JWT)
- MUST validate `X-Hub-Signature-256` when present
- MUST use HTTPS only (Railway/Netlify enforce this)
- MUST configure CORS to allow only Netlify origin
- SHOULD rate-limit `/api/messages` to prevent abuse
- SHOULD avoid logging full message bodies in production (PII)

---

## Ignore Files

Use `.gitignore` and `.geminiignore` to exclude:
- `node_modules/`
- `.env`, `.env.local`
- `dist/`, `build/`
- `*.log`
- Any sensitive credentials or large binary files

Gemini CLI respects these when scanning subdirectories for context files.

---

## Imports

The following files provide detailed module-specific instructions:

```markdown
@./backend/BACKEND.md
@./frontend/FRONTEND.md
@./DATABASE.md
@./WHATSAPP_API.md
```

**You MUST create these files** in the specified locations using the content provided in the sections below.
