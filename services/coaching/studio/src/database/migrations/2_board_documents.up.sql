-- studio: Live Board documents (spec 047 Phase 2). One Yjs document per board — the merged
-- CRDT state studio-sync persists; `studio_boards.content` stays the readable projection of it
-- (every other reader keeps using content). Tenant isolation: RLS ENABLE + FORCE
-- (template: tenantTableSql). Additive: nothing reads it until the Live Boards flag is on.

CREATE TABLE board_documents (
  id            uuid PRIMARY KEY,                   -- brd_… (the board's own id)
  tenant_id     uuid NOT NULL,
  ydoc_state    bytea NOT NULL,                     -- Y.encodeStateAsUpdate, ≤ 512 KiB (checked in code)
  size_bytes    int NOT NULL,
  board_version int NOT NULL,                        -- studio_boards.version this state projects to
  updated_by    uuid NOT NULL,                      -- usr_… of the last persisting participant
  updated_at    timestamptz NOT NULL
);

-- board_documents: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS board_documents_tenant_idx ON board_documents (tenant_id);
ALTER TABLE board_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY board_documents_tenant_isolation ON board_documents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY board_documents_migration_bypass ON board_documents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
