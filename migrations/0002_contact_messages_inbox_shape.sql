-- Reshape shipsite_contact_messages to the inbox contract
-- (.shipsite/plan/owner-accounts.md): id "msg_" + 16 lowercase hex, path the
-- page the message was sent from, payload a JSON object with name, email and
-- message, created_at an ISO time. The old rows (QA tests) are carried over
-- into the new shape so nothing the form stored is lost.
CREATE TABLE shipsite_contact_messages_new (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
INSERT INTO shipsite_contact_messages_new (id, path, payload, created_at)
  SELECT 'msg_' || substr(id, 1, 16),
         page,
         json_object('name', name, 'email', email, 'message', message),
         replace(created_at, ' ', 'T') || 'Z'
  FROM shipsite_contact_messages;
DROP TABLE shipsite_contact_messages;
ALTER TABLE shipsite_contact_messages_new RENAME TO shipsite_contact_messages;
CREATE INDEX IF NOT EXISTS idx_contact_created ON shipsite_contact_messages (created_at);
