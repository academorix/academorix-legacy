-- activity (spec 056 §14, §16; D8, D10): record identity and the Activity capability.
--   activity_comments   comments + one level of replies on a record (entity_type + entity_id =
--                       the record's public id). Bodies may name people; edits keep the latest
--                       body only, deletes are soft (the row stays as "deleted", body cleared).
--                       mentions / attachments are small JSON lists (ids + display names /
--                       file metadata — never a URL: files mints one per read).
--   activity_reactions  one row per user × comment × emoji (a fixed set).
--   record_refs         the human display id of a record: a per-tenant, per-type sequence
--                       (ATH-000123), assigned on first show, never reused.
--   record_qr_tokens    revocable QR tokens for a record. The token the QR carries is
--                       "<id>.<HMAC>" — no record id, no personal data.
-- Tenant isolation: every table is tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id;
-- template: @academorix/db tenantTableSql).

CREATE TABLE activity_comments (
  id              uuid PRIMARY KEY,                -- acm_…
  tenant_id       uuid NOT NULL,
  entity_type     text NOT NULL,                   -- athlete | team | session | document | invoice | order | staff | season
  entity_id       text NOT NULL,                   -- the record's public id (ath_…)
  parent_id       uuid NULL,                       -- acm_… of the top-level comment (replies)
  author_user_id  uuid NOT NULL,                   -- usr_…
  author_name     text NOT NULL,
  body            text NOT NULL,                   -- ≤ 4000 characters; '' once deleted
  mentions        jsonb NOT NULL,                  -- [{ userId, name }]
  attachments     jsonb NOT NULL,                  -- [{ id: fil_…, name, mime, sizeBytes }]
  pinned_at       timestamptz NULL,
  pinned_by       text NULL,
  resolved_at     timestamptz NULL,
  resolved_by     text NULL,
  edited_at       timestamptz NULL,
  deleted_at      timestamptz NULL,
  created_at      timestamptz NOT NULL
);
CREATE INDEX activity_comments_entity_idx ON activity_comments (tenant_id, entity_type, entity_id, created_at);

CREATE TABLE activity_reactions (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  comment_id  uuid NOT NULL,                       -- acm_…
  user_id     uuid NOT NULL,                       -- usr_…
  emoji       text NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE UNIQUE INDEX activity_reactions_one_idx ON activity_reactions (tenant_id, comment_id, user_id, emoji);

CREATE TABLE record_refs (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  record_type  text NOT NULL,
  public_id    text NOT NULL,
  seq          integer NOT NULL,
  created_at   timestamptz NOT NULL
);
CREATE UNIQUE INDEX record_refs_public_idx ON record_refs (tenant_id, public_id);
CREATE UNIQUE INDEX record_refs_seq_idx ON record_refs (tenant_id, record_type, seq);

CREATE TABLE record_qr_tokens (
  id               uuid PRIMARY KEY,               -- rqr_…
  tenant_id        uuid NOT NULL,
  record_type      text NOT NULL,
  public_id        text NOT NULL,
  created_by       uuid NOT NULL,                  -- usr_…
  created_by_name  text NOT NULL,
  created_at       timestamptz NOT NULL,
  revoked_at       timestamptz NULL,
  revoked_by       text NULL
);
CREATE INDEX record_qr_tokens_record_idx ON record_qr_tokens (tenant_id, public_id);

-- activity_comments: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS activity_comments_tenant_idx ON activity_comments (tenant_id);
ALTER TABLE activity_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_comments FORCE ROW LEVEL SECURITY;
CREATE POLICY activity_comments_tenant_isolation ON activity_comments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY activity_comments_migration_bypass ON activity_comments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- activity_reactions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS activity_reactions_tenant_idx ON activity_reactions (tenant_id);
ALTER TABLE activity_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_reactions FORCE ROW LEVEL SECURITY;
CREATE POLICY activity_reactions_tenant_isolation ON activity_reactions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY activity_reactions_migration_bypass ON activity_reactions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- record_refs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS record_refs_tenant_idx ON record_refs (tenant_id);
ALTER TABLE record_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE record_refs FORCE ROW LEVEL SECURITY;
CREATE POLICY record_refs_tenant_isolation ON record_refs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY record_refs_migration_bypass ON record_refs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- record_qr_tokens: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS record_qr_tokens_tenant_idx ON record_qr_tokens (tenant_id);
ALTER TABLE record_qr_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE record_qr_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY record_qr_tokens_tenant_isolation ON record_qr_tokens
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY record_qr_tokens_migration_bypass ON record_qr_tokens
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
