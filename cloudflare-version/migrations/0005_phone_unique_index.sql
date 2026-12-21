-- Enforce one RoomieMatch account per normalized E.164 phone number.
-- Phone ownership is not verified in this release; WhatsApp verification is planned later.
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique
ON users(json_extract(data_json, '$.phone'))
WHERE json_extract(data_json, '$.phone') IS NOT NULL
  AND json_extract(data_json, '$.phone') <> '';
