-- Responses to counter writes, keyed by the id the local counter sends, so a change
-- replayed after a dropped connection is applied once.
CREATE TABLE idempotency (
  key TEXT PRIMARY KEY,
  status INTEGER NOT NULL,
  body TEXT NOT NULL,
  at TEXT NOT NULL
);
