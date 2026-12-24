-- WhatsApp OTP challenges and trusted devices.
-- Existing user rows are preserved. The migration does not send messages or enable OTP by itself.
CREATE TABLE IF NOT EXISTS otp_challenges (
  challenge_id TEXT PRIMARY KEY,
  user_id INTEGER,
  email TEXT NOT NULL,
  google_sub TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('signup', 'login', 'phone_verify')),
  otp_hash TEXT NOT NULL,
  profile_json TEXT NOT NULL DEFAULT '{}',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  send_count INTEGER NOT NULL DEFAULT 1,
  last_sent_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone_created
  ON otp_challenges(phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_expiry
  ON otp_challenges(expires_at);

CREATE TABLE IF NOT EXISTS trusted_devices (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  device_label TEXT NOT NULL DEFAULT 'Unknown device',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_trusted_devices_user
  ON trusted_devices(user_id, revoked_at, expires_at);
