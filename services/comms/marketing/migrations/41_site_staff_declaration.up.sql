-- The staff declaration, finding 49 (sites revamp wave 17). Number 41: 39 is the highest at the time
-- of writing; re-check at merge.
--
-- The Coaches section of the Website editor asks the person in charge to confirm that only adult
-- staff (18 or over) appear on a public page. The confirmation is recorded here: WHO and WHEN, per
-- academy, the latest one. It is never written into the site document (the published document is
-- public: no member id or name may go into it). The same fact is also an audit event
-- (`site.staff_declaration_confirmed`, kept as a safeguarding record); this row only lets the
-- editor say "Confirmed by {name}" after a reload without reading another service's audit trail.
--   confirmed_by  the member who confirmed (user id; the name is read per request, never stored).
--                 Cleared (NULL) when that account is erased: the declaration stands, the person
--                 does not (`site-asks-erasure.ts`).
--   confirmed_at  the server's clock, never the client's
--   times         how many days it has been confirmed again (at most one a day)
--
-- Tenant-owned: RLS ENABLE + FORCE with the tenant policy; tenant erasure deletes the row with the
-- academy.
CREATE TABLE site_staff_declarations (
  tenant_id     uuid PRIMARY KEY,
  confirmed_by  uuid NULL,
  confirmed_at  timestamptz NOT NULL DEFAULT now(),
  times         integer NOT NULL DEFAULT 1
);

ALTER TABLE site_staff_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_staff_declarations FORCE ROW LEVEL SECURITY;
CREATE POLICY site_staff_declarations_tenant_isolation ON site_staff_declarations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_staff_declarations_migration_bypass ON site_staff_declarations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
