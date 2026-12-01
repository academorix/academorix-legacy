-- Stacking governance exceptions per academy (ACA-2492, the follow-up to P23 / ACA-769). Number 73.
--
-- add_on_stacking_exceptions: an academy Ops has excused, for a while, from the stacking comparison
-- ("these add-ons cost X a month; Business includes them for Y more"): a sales conversation, a
-- contract price being agreed. While `ends_at` is ahead, the academy's own read
-- (`GET /tenancy/add-ons/stacking`: Settings > Plan and checkout) answers no comparison; Ops still
-- sees the full comparison and the exception. Display only: nothing is charged, refused or
-- discounted by it. One row per academy: setting it again replaces the row (a new end), clearing
-- deletes it, a lapsed row counts for nothing. Written only by the internal
-- `opsSetStackingException` (the Support Service's operator gate: roster `billing` + second factor,
-- audited in the academy's log and the operator trail).
--   reason    the operator's own words (the same text the audit and the trail keep); no member data
--   ends_at   when it lapses: 1 to 365 days after it was set
--   set_by    usr_… of the operator who set it (Ops shows the name, read per request)
CREATE TABLE add_on_stacking_exceptions (
  tenant_id  uuid PRIMARY KEY,
  reason     text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 2000),
  ends_at    timestamptz NOT NULL,
  set_by     text NOT NULL CHECK (char_length(set_by) BETWEEN 1 AND 64),
  set_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > set_at)
);

ALTER TABLE add_on_stacking_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE add_on_stacking_exceptions FORCE ROW LEVEL SECURITY;
CREATE POLICY add_on_stacking_exceptions_tenant_isolation ON add_on_stacking_exceptions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY add_on_stacking_exceptions_migration_bypass ON add_on_stacking_exceptions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
