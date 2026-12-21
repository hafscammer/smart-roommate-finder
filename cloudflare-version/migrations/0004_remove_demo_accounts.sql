-- Remove the legacy demo.test accounts and only the activity tied to those accounts.
-- Back up the D1 database before applying this migration.
-- Real accounts and activity between real accounts are retained.

UPDATE users
SET data_json = json_set(
  data_json,
  '$.saved',
  json(COALESCE((
    SELECT json_group_array(value)
    FROM json_each(users.data_json, '$.saved')
    WHERE CAST(value AS INTEGER) NOT IN (
      SELECT id FROM users WHERE lower(email) LIKE '%@demo.test'
    )
  ), '[]')),
  '$.blocked',
  json(COALESCE((
    SELECT json_group_array(value)
    FROM json_each(users.data_json, '$.blocked')
    WHERE CAST(value AS INTEGER) NOT IN (
      SELECT id FROM users WHERE lower(email) LIKE '%@demo.test'
    )
  ), '[]'))
)
WHERE lower(email) NOT LIKE '%@demo.test';

DELETE FROM feedback
WHERE by_user IN (SELECT id FROM users WHERE lower(email) LIKE '%@demo.test')
   OR target_user IN (SELECT id FROM users WHERE lower(email) LIKE '%@demo.test');

DELETE FROM reports
WHERE CAST(json_extract(data_json, '$.by') AS INTEGER) IN (
        SELECT id FROM users WHERE lower(email) LIKE '%@demo.test'
      )
   OR CAST(json_extract(data_json, '$.target') AS INTEGER) IN (
        SELECT id FROM users WHERE lower(email) LIKE '%@demo.test'
      );

DELETE FROM messages
WHERE from_user IN (SELECT id FROM users WHERE lower(email) LIKE '%@demo.test')
   OR to_user IN (SELECT id FROM users WHERE lower(email) LIKE '%@demo.test');

DELETE FROM requests
WHERE from_user IN (SELECT id FROM users WHERE lower(email) LIKE '%@demo.test')
   OR to_user IN (SELECT id FROM users WHERE lower(email) LIKE '%@demo.test');

DELETE FROM users
WHERE lower(email) LIKE '%@demo.test';
