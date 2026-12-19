CREATE TABLE companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  domain text NOT NULL UNIQUE CHECK (domain=lower(domain)),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mailboxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  email text NOT NULL UNIQUE CHECK (email=lower(email)),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN mailbox_id uuid UNIQUE REFERENCES mailboxes(id) ON DELETE RESTRICT;
ALTER TABLE users ADD COLUMN mail_suspended boolean NOT NULL DEFAULT false;
CREATE INDEX mailboxes_company_idx ON mailboxes(company_id);

-- Existing user IDs, addresses, passwords, and mailbox contents stay intact.
INSERT INTO companies(name,domain)
SELECT DISTINCT split_part(email,'@',2),split_part(email,'@',2)
FROM users WHERE role='user'
ON CONFLICT(domain) DO NOTHING;

INSERT INTO mailboxes(company_id,email,created_at)
SELECT c.id,u.email,u.created_at
FROM users u JOIN companies c ON c.domain=split_part(u.email,'@',2)
WHERE u.role='user'
ON CONFLICT(email) DO NOTHING;

UPDATE users u SET mailbox_id=b.id
FROM mailboxes b WHERE b.email=u.email AND u.role='user';
