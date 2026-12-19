CREATE TABLE mail_banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  image text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE companies ADD COLUMN banner_id uuid REFERENCES mail_banners(id);
ALTER TABLE users ADD COLUMN banner_id uuid REFERENCES mail_banners(id);
ALTER TABLE emails ADD COLUMN banner_id uuid REFERENCES mail_banners(id);
CREATE INDEX emails_banner_idx ON emails(banner_id) WHERE banner_id IS NOT NULL;
