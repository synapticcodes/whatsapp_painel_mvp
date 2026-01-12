ALTER TABLE wa_inbox.messages
  ADD COLUMN IF NOT EXISTS source TEXT;

UPDATE wa_inbox.messages
SET source = CASE
  WHEN direction = 'inbound' THEN 'inbound'
  ELSE 'operator'
END
WHERE source IS NULL;

ALTER TABLE wa_inbox.messages
  ALTER COLUMN source SET DEFAULT 'operator',
  ALTER COLUMN source SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'messages_source_check'
  ) THEN
    ALTER TABLE wa_inbox.messages
      ADD CONSTRAINT messages_source_check
      CHECK (source IN ('inbound', 'operator', 'agent'));
  END IF;
END $$;
