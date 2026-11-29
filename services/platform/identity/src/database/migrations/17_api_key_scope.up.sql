-- Scoped API keys (row 20.30). A key now carries:
--   scope_path   the node it acts within (an organization, branch …); NULL = the whole academy
--   permissions  permission-group id → 'full' | 'read' (a group left out is none); NULL = a key
--                created before this change, which keeps acting with all its creator's grants
--   expires_at   after it the key is dead; NULL = no expiry
-- The creator's live grants still cap everything (identity/auth.ts narrows them per request).
-- Existing RLS policies (tenant isolation + the by-hash lookup) cover the new columns.
ALTER TABLE api_keys
  ADD COLUMN scope_path text,
  ADD COLUMN permissions jsonb,
  ADD COLUMN expires_at timestamptz;

ALTER TABLE api_keys
  ADD CONSTRAINT api_keys_permissions_object
  CHECK (permissions IS NULL OR jsonb_typeof(permissions) = 'object');
