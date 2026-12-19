-- Uploaded images (stylist photos), kept in the database so no extra storage service is needed.
CREATE TABLE media (
  key          TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  data         BLOB NOT NULL,
  created_at   TEXT NOT NULL
);
