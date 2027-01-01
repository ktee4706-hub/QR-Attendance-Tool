-- School & Office Static QR Attendance & Admin Web App
-- Database schema (PostgreSQL)
-- NOTE: Intentionally contains NO seed or dummy data. All tables start 100% empty.

CREATE TABLE IF NOT EXISTS organizations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  static_qr_token VARCHAR(64) NOT NULL UNIQUE,
  cutoff_time TIME NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(30) NULL,
  password_hash TEXT NULL,
  google_id VARCHAR(255) NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS members (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  phone VARCHAR(30) NULL,
  email VARCHAR(255) NULL,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT members_phone_or_email_exclusive CHECK (
    (phone IS NOT NULL AND email IS NULL) OR (phone IS NULL AND email IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_members_org_phone
  ON members (org_id, phone)
  WHERE phone IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_members_org_email
  ON members (org_id, LOWER(email))
  WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS otp_verifications (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  contact_type VARCHAR(10) NOT NULL CHECK (contact_type IN ('phone', 'email')),
  contact_value VARCHAR(255) NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_member_created
  ON otp_verifications (member_id, created_at DESC);

CREATE TABLE IF NOT EXISTS attendance_logs (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  check_in_time TIME NULL,
  check_out_time TIME NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('On Time', 'Late', 'Absent')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT attendance_unique_org_member_date UNIQUE (org_id, member_id, log_date)
);

CREATE INDEX IF NOT EXISTS idx_attendance_org_date
  ON attendance_logs (org_id, log_date);

CREATE INDEX IF NOT EXISTS idx_attendance_member_date
  ON attendance_logs (member_id, log_date);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  phone VARCHAR(30) NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_push_subs_org
  ON push_subscriptions (org_id);

CREATE INDEX IF NOT EXISTS idx_push_subs_member
  ON push_subscriptions (member_id);
