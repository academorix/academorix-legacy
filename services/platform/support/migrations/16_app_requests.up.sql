-- Requests for an app the Apps store does not list (ACA-2607, board AppsStoreRequest): which tool,
-- what it should do, an email to answer, where it was sent from and the page's language. A
-- signed-in member's request carries their user and, unless they removed it, the academy of their
-- session (both from AuthData, never from the request); a signed-out visitor's carries neither.
-- The email is kept only to answer: every row is deleted 90 days after it was sent
-- (support-app-request-retention), and an erased account takes its rows with it.
--
-- RLS ENABLE + FORCE. An academy's rows answer only inside that academy (app.tenant_id); a row
-- with no academy answers to no tenant at all. The one way to add a row without an academy is an
-- INSERT made with no tenant set (`app_requests_unattached_insert`); it never lets anyone read one.
-- The team mail retry and the retention sweep read across academies through the migration-bypass
-- clause (`withPrivileged`), as the API request log's sweep does.
CREATE TABLE app_requests (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NULL,                          -- the session's academy (ten_…), or none
  user_id          uuid NULL,                          -- the member (usr_…); none when signed out
  tool             text NOT NULL,
  purpose          text NOT NULL,
  reply_to         text NOT NULL,                      -- the email to answer (PII, AGENTS.md)
  source           text NOT NULL,
  locale           text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  mailed_at        timestamptz NULL,                   -- the team inbox has it
  attempts         integer NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_requests_tool_chk CHECK (char_length(tool) BETWEEN 2 AND 80),
  CONSTRAINT app_requests_purpose_chk CHECK (char_length(purpose) BETWEEN 10 AND 1000),
  CONSTRAINT app_requests_reply_to_chk CHECK (char_length(reply_to) BETWEEN 6 AND 254),
  CONSTRAINT app_requests_source_chk CHECK (source IN ('search', 'store')),
  CONSTRAINT app_requests_locale_chk CHECK (locale IN ('en', 'ar', 'ru')),
  CONSTRAINT app_requests_academy_needs_member_chk CHECK (tenant_id IS NULL OR user_id IS NOT NULL),
  CONSTRAINT app_requests_attempts_chk CHECK (attempts >= 0)
);
CREATE INDEX IF NOT EXISTS app_requests_tenant_idx ON app_requests (tenant_id) WHERE tenant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS app_requests_user_idx ON app_requests (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS app_requests_unmailed_idx ON app_requests (next_attempt_at) WHERE mailed_at IS NULL;
CREATE INDEX IF NOT EXISTS app_requests_created_idx ON app_requests (created_at);
ALTER TABLE app_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY app_requests_tenant_isolation ON app_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY app_requests_unattached_insert ON app_requests FOR INSERT
  WITH CHECK (tenant_id IS NULL AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL);
CREATE POLICY app_requests_migration_bypass ON app_requests
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
