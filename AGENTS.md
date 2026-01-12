# AGENTS.md

**Project:** WhatsApp Cloud API Inbox MVP
**Target Audience:** AI Coding Agents
**Last Updated:** 2026-01-08
**Blueprint Reference:** `blueprint_whatsapp_mvp.md`

---

## Project Summary & Scope

This is a **private WhatsApp inbox** MVP for a single operator. The system allows receiving inbound WhatsApp messages in real-time via webhooks, replying to users with text (and optionally media), showing message delivery/read status, and persisting all conversations in a Neon Postgres database.

**Critical constraint:** Meta WhatsApp Cloud API does NOT provide any endpoint to fetch past messages. All history must be stored in our database. Incoming messages arrive ONLY via webhooks.

**Tech Stack:**
- **Frontend:** React 18+ (Vite), TypeScript, Socket.IO client → Deploy to Netlify
- **Backend:** Node.js 20+, Express, Socket.IO server, TypeScript → Deploy to Railway
- **Database:** Neon (serverless PostgreSQL)
- **Provider:** Meta WhatsApp Cloud API (Graph API v21.0)

**Deployment URLs:**
- Frontend (Netlify): https://waba-frontend.netlify.app
- Backend (Railway): https://waba-frontend-production.up.railway.app

**Scope:**
- Must-have: Conversation list, chat view, send text messages, message status tracking, real-time updates, persistence, operator authentication, webhook security
- Nice-to-have: Reply-to-message (quote context), basic media (image + document)
- Out of scope: Multi-operator, automation/bots, complex media storage (S3), advanced moderation

---

## Prerequisites & Environment Setup

### Required Accounts & Services

1. **Meta WhatsApp Cloud API**
   - Meta Developer App with WhatsApp enabled
   - WABA (WhatsApp Business Account) + registered phone number
   - Permanent access token (system user token recommended)
   - `PHONE_NUMBER_ID` for sending messages
   - Webhook configured to point to Railway backend

2. **Neon Postgres**
   - Project + database created
   - `DATABASE_URL` connection string

3. **Hosting**
   - Railway account (backend deployment)
   - Netlify account (frontend deployment)

### Local Development Environment

**Backend:**
```bash
cd backend
npm install
cp .env.example .env
# Fill in all required environment variables (see section below)
npm run dev  # Runs on localhost:3000
```

**Frontend:**
```bash
cd frontend
npm install
cp .env.example .env
# Fill in VITE_API_BASE_URL and VITE_SOCKET_URL
npm run dev  # Runs on localhost:5173
```

**Database Setup:**
```bash
cd backend
npm run migrate:up  # Apply DDL migrations to Neon
```

### Required Environment Variables

**Backend (`.env`):**
```bash
# Server
PORT=3000
NODE_ENV=development
FRONTEND_ORIGIN=http://localhost:5173

# Auth (choose Basic Auth for MVP)
BASIC_AUTH_USER=admin
BASIC_AUTH_PASS=strong-password-here

# Neon
DATABASE_URL=postgres://user:pass@host/db

# WhatsApp / Meta
GRAPH_API_VERSION=v21.0
WHATSAPP_ACCESS_TOKEN=your-permanent-token
WHATSAPP_PHONE_NUMBER_ID=your-phone-number-id
WHATSAPP_WABA_ID=your-waba-id
WHATSAPP_VERIFY_TOKEN=random-string-for-webhook-verification

# Webhook security
META_APP_SECRET=your-facebook-app-secret
```

**Frontend (`.env`):**
```bash
VITE_API_BASE_URL=http://localhost:3000
VITE_SOCKET_URL=http://localhost:3000
```

### Webhook Tunneling (Local Development)

Use ngrok or Cloudflare Tunnel to expose local backend:
```bash
ngrok http 3000
# Copy the public HTTPS URL (e.g., https://abc123.ngrok.io)
# Configure in Meta Developer Dashboard:
#   - Webhook URL: https://abc123.ngrok.io/webhook
#   - Verify token: same as WHATSAPP_VERIFY_TOKEN
#   - Subscribe to field: messages
```

---

## Build & Test Instructions

### Backend

**Build:**
```bash
cd backend
npm run build  # Compiles TypeScript to dist/
```

**Run Tests:**
```bash
cd backend
npm test  # Runs Jest unit tests
npm run test:integration  # Runs integration tests (if available)
```

**Lint:**
```bash
cd backend
npm run lint  # ESLint + Prettier check
npm run lint:fix  # Auto-fix linting issues
```

**Type Check:**
```bash
cd backend
npm run type-check  # TypeScript compiler check (no emit)
```

### Frontend

**Build:**
```bash
cd frontend
npm run build  # Vite build → outputs to dist/
```

**Run Tests:**
```bash
cd frontend
npm test  # Runs Vitest unit tests
```

**Lint:**
```bash
cd frontend
npm run lint  # ESLint + Prettier check
npm run lint:fix  # Auto-fix linting issues
```

**Type Check:**
```bash
cd frontend
npm run type-check  # TypeScript compiler check
```

### Database Migrations

**Apply migrations:**
```bash
cd backend
npm run migrate:up
```

**Rollback migrations:**
```bash
cd backend
npm run migrate:down
```

**Create new migration:**
```bash
cd backend
npm run migrate:create <migration-name>
```

---

## Key Code Style & Architecture Guidelines

### General Rules

- **TypeScript strict mode** is enabled in both frontend and backend
- **Prettier** with 2-space indentation for all files
- **Never log secrets** (`WHATSAPP_ACCESS_TOKEN`, `META_APP_SECRET`, full message bodies in production)
- **Always use specialized tools** (Read/Edit/Write) instead of bash cat/sed/echo for file operations
- **Read files before modifying** — never propose changes to code you haven't read

### Backend Architecture

**Module Boundaries:**
- `routes/` — Express route handlers (webhook.ts, api.ts)
- `whatsapp/` — WhatsApp Graph API client (whatsappClient.ts)
- `realtime/` — Socket.IO server logic (socket.ts)
- `db/` — Postgres connection pool + query functions (pool.ts, queries.ts)
- `middleware/` — Express middleware (auth.ts, rawBody.ts)

**Key Patterns:**
- **Idempotent webhook processing:** Use `ON CONFLICT (wa_message_id) DO NOTHING` for message inserts
- **Raw body preservation:** Webhook POST handler must preserve raw request body bytes for signature validation
- **Quick 200 response:** Webhook POST must return 200 within 5 seconds; do not block on heavy operations
- **Structured logging:** Include `request_id`, `wa_message_id`, `event_type` in all logs
- **Error handling:** Try/catch in all async route handlers; store errors in `messages.error_code` and `messages.error_message`

**Database Queries:**
- Use parameterized queries (`$1`, `$2`) to prevent SQL injection
- Use `RETURNING *` to get inserted/updated rows in one query
- Always handle unique constraint violations for `wa_message_id`

**WhatsApp Client:**
- All functions must accept config object with `graphApiVersion`, `phoneNumberId`, `accessToken`
- Log full error responses (status code + body) from Graph API
- Return user-friendly error messages to frontend

### Frontend Architecture

**Component Structure:**
- `components/` — React components (SidebarConversationList.tsx, ChatWindow.tsx, MessageList.tsx, Composer.tsx)
- `api/` — REST API client wrapper (client.ts)
- `realtime/` — Socket.IO client (socket.ts)

**State Management:**
- Use React Context + useState (no Redux/Zustand needed for MVP)
- Global state: `conversations[]`, `messagesByConversationId`, `activeConversationId`, `socketConnected`

**Real-time Flow:**
1. On load: fetch conversations + connect socket
2. On conversation select: fetch messages + emit `subscribe` + mark as read
3. On `message_new`: append to messages + update sidebar preview
4. On send: optimistic UI with temporary ID + replace with server response
5. On `message_status`: update status icon

**Status Icons (WhatsApp-like):**
- `queued`: clock icon (gray)
- `sent`: single checkmark (gray)
- `delivered`: double checkmark (gray)
- `read`: double checkmark (blue)
- `failed`: warning icon (red) + tooltip

### Security Rules

- **NEVER expose `WHATSAPP_ACCESS_TOKEN` in frontend code or environment variables**
- **ALWAYS validate `X-Hub-Signature-256` header** in webhook POST handler
- **Use HTTPS only** (Railway and Netlify enforce this)
- **Enable CORS** for Netlify origin only (configured in backend)
- **Rate limit `/api/messages`** to prevent abuse
- **Store minimal PII** — avoid logging full message bodies in production

---

## Project Structure & Navigation Hints

```
repo/
  AGENTS.md                     ← You are here
  GEMINI.md                     ← Gemini CLI context file
  blueprint_whatsapp_mvp.md     ← Full system blueprint
  DATABASE.md                   ← Database schema + queries
  WHATSAPP_API.md               ← WhatsApp Cloud API docs

  backend/
    BACKEND.md                  ← Backend-specific instructions
    src/
      index.ts                  ← Entry point
      server.ts                 ← Express + Socket.IO setup
      routes/
        webhook.ts              ← GET /webhook (verify) + POST /webhook (events)
        api.ts                  ← Private API routes (/api/conversations, /api/messages)
      whatsapp/
        whatsappClient.ts       ← Graph API wrapper functions
      realtime/
        socket.ts               ← Socket.IO server
      db/
        pool.ts                 ← Postgres connection pool
        queries.ts              ← Database query functions
      middleware/
        auth.ts                 ← Basic Auth or JWT middleware
        rawBody.ts              ← Raw body preservation for signature validation
    migrations/
      001_create_tables.sql     ← DDL for contacts, conversations, messages, webhook_events
      002_add_indices.sql       ← Indices for performance
    package.json
    tsconfig.json
    .env.example

  frontend/
    FRONTEND.md                 ← Frontend-specific instructions
    src/
      main.tsx                  ← Entry point
      App.tsx                   ← Root component (layout)
      api/
        client.ts               ← REST API wrapper (fetch)
      realtime/
        socket.ts               ← Socket.IO client
      components/
        SidebarConversationList.tsx
        ChatWindow.tsx
        MessageList.tsx
        Composer.tsx
    vite.config.ts
    package.json
    .env.example
```

**When editing webhook handler:** See `backend/src/routes/webhook.ts` + `WHATSAPP_API.md` for payload shapes
**When editing database queries:** See `backend/src/db/queries.ts` + `DATABASE.md` for schema
**When editing WhatsApp client:** See `backend/src/whatsapp/whatsappClient.ts` + `WHATSAPP_API.md` for endpoints
**When editing UI components:** See `frontend/src/components/` + `FRONTEND.md` for state flow

---

## Common Pitfalls & Do/Don't Rules

### ✅ DO

- **Read files before modifying** — NEVER propose changes without reading existing code
- **Deduplicate messages** using `wa_message_id` unique constraint
- **Respond 200 quickly** to webhook POSTs (within 5 seconds)
- **Store raw webhook payloads** in `webhook_events` table for debugging
- **Validate webhook signatures** using `X-Hub-Signature-256` and `META_APP_SECRET`
- **Mark todos as completed immediately** after finishing each task
- **Use TodoWrite** for tasks with 3+ distinct steps
- **Ask questions** via AskUserQuestion when requirements are unclear
- **Enforce 24-hour window** for free-form messages (detect early; suggest templates if outside)
- **Use specialized tools** (Read/Edit/Write/Glob/Grep) instead of bash commands for file operations
- **Test webhook handling** manually by sending real WhatsApp messages to business number
- **Preserve exact indentation** when editing code (tabs vs spaces)

### ❌ DON'T

- **Don't guess URLs** unless they are for programming help
- **Don't create files unnecessarily** — prefer editing existing files
- **Don't over-engineer** — no features beyond what's requested, no premature abstractions
- **Don't add comments/docstrings** to code you didn't change
- **Don't add error handling** for scenarios that can't happen (trust internal code)
- **Don't use git --amend** unless HEAD commit was created by you AND hasn't been pushed
- **Don't commit changes** unless user explicitly asks
- **Don't use bash cat/sed/echo** for file operations — use Read/Edit/Write tools
- **Don't log full message bodies** in production (PII concerns)
- **Don't expose admin operations** (template creation, WABA subscriptions) via inbox UI
- **Don't attempt to fetch conversation history** from WhatsApp Cloud API — it doesn't exist
- **Don't use emojis** unless user explicitly requests them
- **Don't batch todo completions** — mark each task complete immediately after finishing

### Specific Pitfalls

**Webhook handling:**
- If webhook delivers duplicate messages, unique constraint will fail — this is expected, always respond 200
- If status update arrives for unknown `wa_message_id`, log warning and store in `webhook_events` (don't crash)
- Signature validation requires raw body bytes — use middleware to preserve before JSON parsing

**Database:**
- Always use `ON CONFLICT` clauses for upserts to handle race conditions
- Connection pooling max should be 20 for Neon (serverless limits)
- SSL is required for Neon connections: `ssl: { rejectUnauthorized: false }`

**WhatsApp API:**
- Phone numbers must be in international format (no `+` or spaces): `5511999999999`
- Media download URLs expire after ~5 minutes — fetch immediately or cache
- 24-hour customer service window: detect early and return `OUTSIDE_WINDOW` error if outside

**Frontend:**
- Use `credentials: 'include'` in all fetch calls (for Basic Auth or cookies)
- Socket.IO event listeners must be registered BEFORE selecting conversation
- Optimistic UI messages must be replaced with server response (includes `wa_message_id`)

---

## PR / Commit / Release Workflow

### Commit Message Format

Follow conventional commits:
```
<type>: <description>

[optional body]

Co-Authored-By: Claude Sonnet 4.5 <noreply@anthropic.com>
```

**Types:**
- `feat`: New feature
- `fix`: Bug fix
- `refactor`: Code refactoring (no behavior change)
- `test`: Add or update tests
- `docs`: Documentation changes
- `chore`: Maintenance tasks (deps, config)

**Examples:**
```
feat: add webhook signature validation

Implements HMAC-SHA256 signature verification for webhook POST requests
using META_APP_SECRET. Always responds 200 even on invalid signature to
avoid retry storms.

Co-Authored-By: Claude Sonnet 4.5 <noreply@anthropic.com>
```

```
fix: handle duplicate webhook messages gracefully

Add ON CONFLICT DO NOTHING to message insert to prevent errors when Meta
sends duplicate webhook events. Always respond 200 to avoid retry loops.

Co-Authored-By: Claude Sonnet 4.5 <noreply@anthropic.com>
```

### Git Workflow

**Creating commits:**
1. Run `git status` to see all untracked files
2. Run `git diff` to see staged and unstaged changes
3. Run `git log --oneline -5` to see recent commit style
4. Draft commit message following format above
5. Add relevant files: `git add <files>`
6. Create commit with message ending in Co-Authored-By line (use HEREDOC for multi-line)
7. Run `git status` after commit to verify success

**Important rules:**
- NEVER update git config
- NEVER run destructive commands (push --force, hard reset) unless user explicitly requests
- NEVER skip hooks (--no-verify) unless user explicitly requests
- NEVER force push to main/master (warn user if requested)
- ONLY use --amend when: (1) user requested OR commit succeeded but hook auto-modified files, AND (2) HEAD commit was created by you in this conversation, AND (3) commit hasn't been pushed
- DO NOT push to remote unless user explicitly asks

**Creating pull requests:**
1. Run `git status` + `git diff` + `git log [base-branch]...HEAD` to understand full changeset
2. Analyze ALL commits that will be included (not just latest)
3. Draft PR summary:
   ```markdown
   ## Summary
   - Bullet point 1
   - Bullet point 2

   ## Test plan
   - [ ] Test step 1
   - [ ] Test step 2

   🤖 Generated with [Claude Code](https://claude.com/claude-code)
   ```
4. Push to remote if needed: `git push -u origin <branch>`
5. Create PR: `gh pr create --title "..." --body "$(cat <<'EOF' ... EOF)"`
6. Return PR URL to user

### PR Requirements

- Include unit tests for new logic
- Update README or relevant `.md` files if adding env vars or changing setup
- Include screenshot/video for UI changes (frontend)
- Ensure all tests pass (`npm test`)
- Ensure linting passes (`npm run lint`)
- Update migration files if schema changes

---

## Security, Compliance & Dependency Rules

### Security Requirements

**Secrets Management:**
- NEVER commit `.env` files or credentials to git
- NEVER expose `WHATSAPP_ACCESS_TOKEN` in frontend code
- NEVER log `WHATSAPP_ACCESS_TOKEN`, `META_APP_SECRET`, or full message bodies in production
- Use environment variables for all secrets

**Webhook Security:**
- MUST validate `X-Hub-Signature-256` header using `META_APP_SECRET`
- MUST use timing-safe comparison (`crypto.timingSafeEqual`)
- MUST respond 200 even on invalid signature (to avoid retry storms)

**Authentication:**
- MUST enable Basic Auth or JWT on all `/api/*` routes
- MUST NOT expose `/webhook` routes to authentication (Meta cannot authenticate)

**CORS:**
- MUST allow only Netlify origin in production
- MUST use `credentials: true` to support cookies/Basic Auth

**Rate Limiting:**
- SHOULD rate-limit `/api/messages` to prevent abuse (e.g., 10 requests/minute per IP)

**Input Validation:**
- ALWAYS use parameterized queries for database operations
- ALWAYS validate request bodies with Zod or similar
- ALWAYS sanitize user input before displaying in UI

### Compliance & PII

- Store minimal PII (only `wa_id`, `display_name`, `text_body`)
- Do NOT log full message bodies in production logs
- Support conversation deletion (cascade delete from `conversations` table)

### Dependency Rules

**Allowed dependencies:**
- Backend: `express`, `socket.io`, `pg`, `zod`, `multer`, `dotenv`, `crypto` (built-in)
- Frontend: `react`, `react-dom`, `socket.io-client`, `vite`

**Forbidden dependencies:**
- No ORM libraries unless explicitly approved (prefer raw SQL with `pg`)
- No heavy frameworks (NestJS, etc.) — keep it simple
- No UI component libraries unless explicitly approved (prefer Tailwind + custom components)

**Updating dependencies:**
```bash
npm outdated  # Check for updates
npm update    # Update within semver range
npm audit     # Check for vulnerabilities
npm audit fix # Fix vulnerabilities automatically
```

### Ignored Files

**`.gitignore` MUST include:**
```
node_modules/
dist/
build/
.env
.env.local
.env.production
*.log
.DS_Store
```

**`.geminiignore` (for Gemini CLI context loading):**
```
node_modules/
dist/
build/
*.log
.env*
```

---

## MVP Acceptance Criteria (Definition of Done)

The MVP is complete when ALL of these criteria are met:

- [ ] When a user sends a WhatsApp message, it appears in the web UI within ~1–2 seconds
- [ ] Operator can reply with text and user receives it in WhatsApp
- [ ] Outbound messages show status updates (sent → delivered → read) when available
- [ ] Conversation history persists across page reloads (stored in Neon)
- [ ] UI is protected by authentication (Basic Auth or JWT)
- [ ] Webhook verification succeeds (GET /webhook returns challenge)
- [ ] Webhook POST returns 200 reliably and processes messages correctly
- [ ] Database unique constraints prevent duplicate messages
- [ ] All tests pass (`npm test` in both frontend and backend)
- [ ] Linting passes (`npm run lint` in both frontend and backend)
- [ ] TypeScript compilation succeeds with no errors
- [ ] Backend deploys successfully to Railway
- [ ] Frontend deploys successfully to Netlify
- [ ] Meta webhook is configured to point to Railway backend
- [ ] `/healthz` endpoint returns 200 with DB connectivity status

---

## Quick Reference: Common Agent Tasks

### Task: Add a new API endpoint

1. Read `backend/src/routes/api.ts` to understand existing patterns
2. Add new route handler with auth middleware
3. Add corresponding database query function in `backend/src/db/queries.ts`
4. Add TypeScript types in appropriate file
5. Update tests in `backend/src/__tests__/api.test.ts`
6. Update `BACKEND.md` to document new endpoint

### Task: Add a new React component

1. Read existing components in `frontend/src/components/` for patterns
2. Create new component file with TypeScript interface for props
3. Import and use in parent component
4. Add tests in `frontend/src/__tests__/<ComponentName>.test.tsx`
5. Update `FRONTEND.md` if component changes state flow

### Task: Add a database migration

1. Read `DATABASE.md` for schema conventions
2. Run `npm run migrate:create <name>` in backend/
3. Write DDL in new migration file (UP and DOWN)
4. Test migration locally: `npm run migrate:up`
5. Update `backend/src/db/queries.ts` if new tables/columns added

### Task: Fix a webhook processing bug

1. Read `WHATSAPP_API.md` for correct payload shape
2. Read `backend/src/routes/webhook.ts` for existing logic
3. Check `webhook_events` table in database for raw payloads
4. Fix parsing logic in webhook.ts
5. Add unit test for new payload shape
6. Test with real WhatsApp message

### Task: Debug Socket.IO connection issues

1. Check browser console for Socket.IO errors
2. Check backend logs for connection events
3. Verify `VITE_SOCKET_URL` in frontend .env matches backend URL
4. Verify CORS configuration in backend allows frontend origin
5. Verify Socket.IO versions match between client and server

---

**End of AGENTS.md**

This file is the single source of truth for AI agents working on this project. Keep it updated as the codebase evolves.
