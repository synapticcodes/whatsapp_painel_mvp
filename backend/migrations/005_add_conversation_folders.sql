CREATE TABLE IF NOT EXISTS wa_inbox.folders (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wa_inbox.conversation_folders (
  conversation_id UUID NOT NULL REFERENCES wa_inbox.conversations(id) ON DELETE CASCADE,
  folder_id       UUID NOT NULL REFERENCES wa_inbox.folders(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, folder_id)
);

INSERT INTO wa_inbox.folders (slug, name)
VALUES ('approved', 'Aprovados'), ('rejected', 'Rejeitados')
ON CONFLICT (slug) DO NOTHING;
