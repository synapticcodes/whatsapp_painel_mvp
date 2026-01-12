CREATE TABLE IF NOT EXISTS wa_inbox.conversation_folder_exclusions (
  conversation_id UUID NOT NULL REFERENCES wa_inbox.conversations(id) ON DELETE CASCADE,
  folder_id       UUID NOT NULL REFERENCES wa_inbox.folders(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, folder_id)
);
