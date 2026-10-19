-- Additive D1 schema for the fictional local demo workflow.
-- The API exposes writes only when HF_ENV=dev, LOCAL_DEMO_WRITES=true, and a local D1 binding exists.
CREATE TABLE IF NOT EXISTS cargo_requests (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS request_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (request_id) REFERENCES cargo_requests(id)
);

CREATE INDEX IF NOT EXISTS request_events_request_id_idx ON request_events(request_id, id DESC);
