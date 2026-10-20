-- Private document bytes for the fictional demo workflow.
-- Additive table; the production request/event records are not changed.
CREATE TABLE IF NOT EXISTS cargo_documents (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  base64_data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (request_id) REFERENCES cargo_requests(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS cargo_documents_request_id_idx ON cargo_documents(request_id, created_at);
