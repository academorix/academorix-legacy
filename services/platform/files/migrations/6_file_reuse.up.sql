-- files (backlog M11): an identical re-upload by the same person reuses their earlier clean file
-- (same tenant, uploader, SHA-256) instead of uploading and scanning it again. Index for that
-- lookup only; RLS on `files` is unchanged.
CREATE INDEX IF NOT EXISTS files_reuse_idx ON files (tenant_id, uploaded_by, sha256, scanned_at)
  WHERE sha256 IS NOT NULL AND status = 'clean';
