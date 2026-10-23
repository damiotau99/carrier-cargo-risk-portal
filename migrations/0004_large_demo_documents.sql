-- Keep document bytes split into bounded D1 values.
-- D1 limits individual strings/rows to 2 MB; chunking permits larger files.
CREATE TABLE IF NOT EXISTS cargo_document_chunks (
  document_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  chunk_data TEXT NOT NULL,
  PRIMARY KEY (document_id, chunk_index),
  FOREIGN KEY (document_id) REFERENCES cargo_documents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS cargo_document_chunks_request_id_idx
  ON cargo_document_chunks(request_id, document_id, chunk_index);
