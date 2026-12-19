ALTER TABLE emails ADD COLUMN message_id text;
CREATE INDEX emails_message_id_idx ON emails(message_id) WHERE message_id IS NOT NULL;
