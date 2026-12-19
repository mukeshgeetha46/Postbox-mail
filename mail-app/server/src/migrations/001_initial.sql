CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  avatar_url text,
  signature text NOT NULL DEFAULT '',
  settings jsonb NOT NULL DEFAULT '{"theme":"system","pageSize":25,"notifications":false}',
  vacation jsonb NOT NULL DEFAULT '{"enabled":false,"subject":"","message":""}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_address text NOT NULL,
  sender_name text NOT NULL,
  subject text NOT NULL DEFAULT '',
  body_html text NOT NULL DEFAULT '',
  body_text text NOT NULL DEFAULT '',
  parent_id uuid REFERENCES emails(id) ON DELETE SET NULL,
  thread_id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_draft boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','queued','sent','failed')),
  scheduled_at timestamptz,
  send_error text,
  is_auto_reply boolean NOT NULL DEFAULT false,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE email_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id uuid NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  external_email text,
  address text NOT NULL,
  type text NOT NULL CHECK (type IN ('to','cc','bcc')),
  UNIQUE(email_id,address)
);
CREATE TABLE user_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email_id uuid NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  folder text NOT NULL CHECK (folder IN ('inbox','sent','drafts','spam','trash','archive')),
  previous_folder text,
  is_read boolean NOT NULL DEFAULT false,
  is_starred boolean NOT NULL DEFAULT false,
  is_important boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  snoozed_until timestamptz,
  UNIQUE(user_id,email_id)
);
CREATE TABLE labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#64748b',
  UNIQUE(user_id,name), UNIQUE(id,user_id)
);
CREATE TABLE email_labels (
  email_id uuid NOT NULL,
  label_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY(email_id,label_id,user_id),
  FOREIGN KEY(label_id,user_id) REFERENCES labels(id,user_id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,email_id) REFERENCES user_emails(user_id,email_id) ON DELETE CASCADE
);
CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id uuid NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  filename text NOT NULL,
  path text NOT NULL UNIQUE,
  size bigint NOT NULL CHECK (size >= 0 AND size <= 26214400),
  mime_type text NOT NULL
);
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,email)
);
CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE password_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE filters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_contains text NOT NULL DEFAULT '',
  subject_contains text NOT NULL DEFAULT '',
  label_id uuid REFERENCES labels(id) ON DELETE SET NULL,
  archive boolean NOT NULL DEFAULT false,
  mark_read boolean NOT NULL DEFAULT false
);
CREATE TABLE blocked_senders (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address text NOT NULL,
  PRIMARY KEY(user_id,address)
);
CREATE TABLE vacation_replies (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address text NOT NULL,
  replied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,address)
);
CREATE INDEX mailbox_folder_idx ON user_emails(user_id,folder,is_read);
CREATE INDEX mailbox_email_idx ON user_emails(email_id);
CREATE INDEX emails_created_idx ON emails(created_at DESC);
CREATE INDEX emails_thread_idx ON emails(thread_id,created_at);
CREATE INDEX emails_schedule_idx ON emails(scheduled_at) WHERE status='queued';
CREATE INDEX emails_search_idx ON emails USING gin(to_tsvector('simple',subject || ' ' || body_text));
CREATE INDEX recipients_email_idx ON email_recipients(email_id);
CREATE INDEX attachments_email_idx ON attachments(email_id);
CREATE INDEX contacts_user_idx ON contacts(user_id);
CREATE INDEX refresh_user_idx ON refresh_tokens(user_id);
CREATE INDEX password_resets_user_idx ON password_resets(user_id);
