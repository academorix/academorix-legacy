-- ACA-2584 (CTO ruling, FIG-88): the Consent Centre (safety) is the one source of truth for photo,
-- emergency treatment (people's "medical") and transport consent. people stops writing
-- `guardian_links.consents` / `consent_log` (kept as read-only history, never dropped here) and
-- keeps a MIRROR of the Consent Centre's current answer per athlete and kind, fed by safety's
-- `consent-changed` events and by the guardian's own write through people (`setConsents`). Every
-- people reader (the athlete summary, households, the data export, the athlete snapshot's
-- `photoConsent`) reads the mirror.
--
-- basis: person (the guardian's own decision) | paper (a signed paper form on file, attested by
-- staff) | paper_legacy (a decision staff recorded before the ruling, no form attached).
CREATE TABLE IF NOT EXISTS athlete_consents (
  tenant_id   uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  kind        text NOT NULL,                   -- photo | emergency_treatment | transport
  granted     boolean NOT NULL,                -- the answer IN FORCE when announced (ACA-1883)
  in_force_until timestamptz NULL,             -- an in-force yes stops counting then (photo grace)
  basis       text NOT NULL,
  decided_at  timestamptz NOT NULL,
  by_user     uuid NULL,                       -- the guardian whose own decision stands
  -- The mirror keeps the greater (decisions_through, resolved_at), never the newer decided_at: a
  -- standing guardian "no" can be older than the desk yes it outranks (ACA-2584 D1).
  decisions_through timestamptz NULL,          -- the latest decision on record when announced
  resolved_at timestamptz NULL,                -- when safety read the answer (re-ask changes)
  unattributed boolean NOT NULL DEFAULT false, -- a legacy tick with no recorder (not confirmed)
  pending_paper boolean NOT NULL DEFAULT false, -- paper after a guardian's own no, unconfirmed
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (athlete_id, kind),
  CHECK (kind IN ('photo', 'emergency_treatment', 'transport')),
  CHECK (basis IN ('person', 'paper', 'paper_legacy'))
);
CREATE INDEX IF NOT EXISTS athlete_consents_tenant_idx ON athlete_consents (tenant_id);
ALTER TABLE athlete_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_consents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS athlete_consents_tenant_isolation ON athlete_consents;
CREATE POLICY athlete_consents_tenant_isolation ON athlete_consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS athlete_consents_migration_bypass ON athlete_consents;
CREATE POLICY athlete_consents_migration_bypass ON athlete_consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The athlete snapshot (`athlete-updated`) carries `photoConsent`: a mirror write raises the
-- athlete's facts_seq like a guardian link write does (migration 17), so the sweep republishes a
-- change whose publish was lost.
CREATE OR REPLACE FUNCTION athlete_consents_facts_seq_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE athletes SET facts_seq = facts_seq + 1
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.athlete_id ELSE NEW.athlete_id END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS athlete_consents_facts_seq_bump ON athlete_consents;
CREATE TRIGGER athlete_consents_facts_seq_bump AFTER INSERT OR UPDATE OR DELETE ON athlete_consents
  FOR EACH ROW EXECUTE FUNCTION athlete_consents_facts_seq_bump();

-- ACA-1883: a mirrored yes that counts only until a time (an unversioned or migrated staff photo
-- yes inside its grace) is turned off once the time passes. The update raises the athlete's
-- facts_seq (trigger above), so the facts sweep republishes the snapshot with `photoConsent` false
-- and development's cards and avatars follow. One function, under the bypass policy for this single
-- question (like `athletes_owing_facts_tenants`); ids only. Returns how many rows it turned off.
CREATE OR REPLACE FUNCTION athlete_consents_lapse(max_rows integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  WITH due AS (
    SELECT athlete_id, kind FROM athlete_consents
     WHERE granted AND in_force_until IS NOT NULL AND in_force_until <= now()
     ORDER BY in_force_until
     LIMIT max_rows
     FOR UPDATE SKIP LOCKED
  )
  UPDATE athlete_consents c
     SET granted = false, in_force_until = NULL, updated_at = now()
    FROM due
   WHERE c.athlete_id = due.athlete_id AND c.kind = due.kind;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN n;
END $$;

-- Which academies already handed their staff-recorded consents to the Consent Centre (once).
CREATE TABLE IF NOT EXISTS consent_legacy_exports (
  tenant_id    uuid PRIMARY KEY,
  exported_at  timestamptz NOT NULL,
  row_count    int NOT NULL
);
ALTER TABLE consent_legacy_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_legacy_exports FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consent_legacy_exports_tenant_isolation ON consent_legacy_exports;
CREATE POLICY consent_legacy_exports_tenant_isolation ON consent_legacy_exports
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS consent_legacy_exports_migration_bypass ON consent_legacy_exports;
CREATE POLICY consent_legacy_exports_migration_bypass ON consent_legacy_exports
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The academies with legacy decisions not handed over yet (one function reads under the bypass
-- policy for this single question, like `athletes_owing_facts_tenants`). Ids only.
CREATE OR REPLACE FUNCTION consent_legacy_export_tenants(max_rows integer) RETURNS SETOF uuid
LANGUAGE plpgsql AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(t.tenant_id) INTO ids FROM (
    SELECT x.tenant_id FROM (
      -- A recorded decision (with or without a recorder), or a tick nobody's decision was
      -- recorded for: both are handed over (an unattributed one as legacy paper, never dropped).
      SELECT l.tenant_id FROM guardian_links l
       WHERE (jsonb_typeof(l.consent_log) = 'object'
              AND EXISTS (SELECT 1 FROM jsonb_each(l.consent_log) e
                           WHERE jsonb_typeof(e.value) = 'object' AND e.value ->> 'at' IS NOT NULL))
          OR (jsonb_typeof(l.consents) = 'object'
              AND EXISTS (SELECT 1 FROM jsonb_each(l.consents) c WHERE c.value = 'true'::jsonb))
      UNION
      SELECT g.tenant_id FROM guest_visits g WHERE g.consent_photo OR g.consent_medical
    ) x
     WHERE NOT EXISTS (SELECT 1 FROM consent_legacy_exports e WHERE e.tenant_id = x.tenant_id)
     LIMIT max_rows
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;

-- The backfill: RLS is FORCEd and the migrator doesn't bypass it, so the block sets
-- `app.bypass_rls` itself (consent-mirror-backfill.test.ts runs it as the migrator would). The
-- link and guest decisions are handed over (and mirrored) by `consent-legacy-export.ts`, which
-- can tell a guardian's own decision from a staff one (the log holds public user ids).
-- backfill:begin
SELECT set_config('app.bypass_rls', 'on', false);
-- A trial video consent staff recorded as the guardian's (or the trialist's) yes is migrated
-- honestly: `paper_form`, marked legacy, no scan and no form, the recorder as the attester. It
-- reads "ask again" (blur, keep, never delete) until the family confirms it. A recorded no stays
-- a no (protective). The original giver is kept as history (`legacyGivenBy`).
UPDATE trial_candidates
   SET video_consent = video_consent
       || jsonb_build_object(
            'givenBy', 'paper_form',
            'legacyGivenBy', video_consent ->> 'givenBy',
            'paperForm', jsonb_build_object(
              'fileId', NULL,
              'formTemplateId', NULL,
              'formVersion', NULL,
              'attestedByUserId', video_consent ->> 'recordedByUserId',
              'attestedAt', video_consent ->> 'recordedAt',
              'attestationVersion', 'legacy',
              'legacy', true))
 WHERE video_consent IS NOT NULL
   AND jsonb_typeof(video_consent) = 'object'
   AND (video_consent ->> 'granted')::boolean IS TRUE
   AND video_consent ->> 'givenBy' IN ('guardian', 'trialist');
SELECT set_config('app.bypass_rls', '', false);
-- backfill:end
