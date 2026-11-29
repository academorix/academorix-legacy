-- files: the Idempotency-Key of the requestUpload that made a row. The cache replay is best effort
-- (allkeys-lru, or a cache blip), so a retried request finds its pending row here instead of
-- making a second one. RLS on `files` is unchanged.
ALTER TABLE files ADD COLUMN request_key text;
CREATE INDEX files_request_key_idx ON files (tenant_id, uploaded_by, request_key)
  WHERE request_key IS NOT NULL;
