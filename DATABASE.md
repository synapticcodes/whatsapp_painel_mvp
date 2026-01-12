# Database Instructions (Neon PostgreSQL)

**Provider:** Neon (serverless Postgres)
**Connection:** `DATABASE_URL` environment variable
**Client:** `pg` or Prisma

---

## Design Principles

1. **Idempotent webhook processing:** Dedupe by `wa_message_id` (unique constraint)
2. **Minimal schema:** Only essential fields (future-proof with JSONB for raw payloads)
3. **Single source of truth:** DB is authoritative for chat history (WhatsApp Cloud API has NO fetch endpoint)

---

## Tables (DDL)

```sql
-- Enable UUID extension (if allowed by Neon)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- CONTACTS: one row per WhatsApp user (customer)
CREATE TABLE IF NOT EXISTS contacts (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  wa_id             TEXT NOT NULL UNIQUE,           -- WhatsApp user ID (phone in international format)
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
  is_open           BOOLEAN NOT NULL DEFAULT TRUE,  -- for future "close conversation"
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
  media_id             TEXT,                        -- WhatsApp media ID (if any)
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

---

## Derived UI State

### `conversations.unread_count`
- **Increment:** On inbound message insert
- **Reset:** When operator opens chat (calls `POST /api/conversations/:id/mark-read`)

### `conversations.last_message_at`
- **Update:** On each inbound/outbound message insert (use trigger or application logic)

---

## Idempotency Rules

### Duplicate messages
- `messages.wa_message_id UNIQUE` constraint prevents duplicates
- If webhook delivers same message twice, `INSERT` will fail with unique constraint violation
- Backend MUST catch this error and respond 200 (do not retry)

### Status updates for unknown messages
- If `wa_message_id` not found in `messages` table:
  - Store in `webhook_events` with `event_type='status_update_orphan'`
  - Log warning
  - Do not crash

---

## Queries (Examples)

### Upsert contact
```sql
INSERT INTO contacts (wa_id, display_name, last_seen_at, updated_at)
VALUES ($1, $2, $3, now())
ON CONFLICT (wa_id)
DO UPDATE SET display_name = EXCLUDED.display_name, last_seen_at = EXCLUDED.last_seen_at, updated_at = now()
RETURNING *;
```

### Upsert conversation
```sql
INSERT INTO conversations (contact_id, last_message_at, updated_at)
VALUES ($1, $2, now())
ON CONFLICT (contact_id)
DO UPDATE SET last_message_at = EXCLUDED.last_message_at, updated_at = now()
RETURNING *;
```

### Insert inbound message (with idempotency)
```sql
INSERT INTO messages (conversation_id, wa_message_id, direction, type, text_body, timestamp_wa)
VALUES ($1, $2, 'inbound', $3, $4, $5)
ON CONFLICT (wa_message_id) DO NOTHING
RETURNING *;
```

### Update message status
```sql
UPDATE messages
SET status = $1, error_code = $2, error_message = $3
WHERE wa_message_id = $4
RETURNING *;
```

### Increment unread count
```sql
UPDATE conversations
SET unread_count = unread_count + 1
WHERE id = $1;
```

### Reset unread count
```sql
UPDATE conversations
SET unread_count = 0
WHERE id = $1;
```

### Fetch conversations (sidebar)
```sql
SELECT
  c.id,
  c.last_message_at,
  c.unread_count,
  co.id AS contact_id,
  co.wa_id,
  co.display_name,
  (SELECT text_body FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message_preview
FROM conversations c
JOIN contacts co ON c.contact_id = co.id
ORDER BY c.last_message_at DESC NULLS LAST;
```

### Fetch messages (paged)
```sql
SELECT *
FROM messages
WHERE conversation_id = $1
ORDER BY created_at ASC
LIMIT $2
OFFSET $3;
```

---

## Migrations

Use a migration tool (e.g., `node-pg-migrate`, Prisma Migrate, or raw SQL files).

### Example structure
```
backend/migrations/
  001_create_tables.sql
  002_add_indices.sql
```

### Run migrations on deploy
```bash
npm run migrate:up
```

---

## Connection Pooling

Use `pg.Pool` with connection limit:

```ts
import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,  // Neon recommends 20 for serverless
  ssl: { rejectUnauthorized: false },  // Neon requires SSL
});

export default pool;
```

---

## Testing

### Unit tests
- Test upsert logic (idempotency)
- Test unique constraint handling

### Integration tests
- Insert duplicate message → verify no error
- Update status for non-existent message → verify warning logged

---

## Common Issues

### Unique constraint violation
- Expected behavior for duplicate webhooks
- Always respond 200 to Meta (do not retry)

### Connection timeouts
- Increase `statement_timeout` in Neon dashboard
- Use connection pooling

### SSL errors
- Ensure `ssl: { rejectUnauthorized: false }` in connection config
