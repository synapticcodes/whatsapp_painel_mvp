CREATE SCHEMA IF NOT EXISTS wa_inbox;
SET search_path TO wa_inbox;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS contacts (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  wa_id             TEXT NOT NULL UNIQUE,
  display_name      TEXT,
  last_seen_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS conversations (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  contact_id        UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  last_message_at   TIMESTAMPTZ,
  unread_count      INTEGER NOT NULL DEFAULT 0,
  is_open           BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (contact_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id        UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  wa_message_id          TEXT UNIQUE,
  wa_context_message_id  TEXT,
  direction              TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
  type                   TEXT NOT NULL,
  text_body              TEXT,
  media_id               TEXT,
  media_mime_type        TEXT,
  media_filename         TEXT,
  status                 TEXT NOT NULL DEFAULT 'received'
                          CHECK (status IN ('received','queued','sent','delivered','read','failed')),
  error_code             TEXT,
  error_message          TEXT,
  timestamp_wa           TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_type    TEXT NOT NULL,
  wa_object     TEXT,
  payload       JSONB NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
