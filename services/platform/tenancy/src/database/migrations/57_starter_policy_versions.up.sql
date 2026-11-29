-- Starter policy texts as versioned records in Ops (HARDCODED-SCAN-PLAN move 6; tenancy/starter-policies.ts).
--
-- The code's wording (policy-templates.ts SEED_TEMPLATES) stays the seed and the fallback. An operator
-- keeps a draft per kind in Ops; another operator records counsel's approval (counsel approves outside
-- Ops: the row keeps counsel's name and a reference, never a document). The text of a kind served to
-- academies is its highest approved version; none approved = the seed.
--
-- GLOBAL by design (Academorix's own wording, no tenant, no RLS), like founding_offer_grants and the
-- website control tables: every read and write goes through starter-policies.ts, behind the support
-- service's operator gate. No personal data of an academy's members: operator user ids and free text
-- the operator wrote (the template, a change note, counsel's name and reference).

CREATE TABLE starter_policy_versions (
  id                uuid PRIMARY KEY,
  kind              text NOT NULL CHECK (kind IN ('terms', 'refund', 'privacy')),
  locale            text NOT NULL DEFAULT 'en' CHECK (locale IN ('en')),
  version           integer NOT NULL CHECK (version > 0),
  status            text NOT NULL CHECK (status IN ('draft', 'approved')),
  body              text NOT NULL CHECK (length(body) BETWEEN 1 AND 50000),
  change_note       text NOT NULL CHECK (length(change_note) BETWEEN 10 AND 500),
  created_by        text NOT NULL,          -- usr_… the operator who started the version (never overwritten)
  drafted_by        text NOT NULL,          -- usr_… the operator who last edited the draft
  drafted_at        timestamptz NOT NULL DEFAULT now(),
  approved_by       text,                   -- usr_… the operator who recorded counsel's approval
  approved_at       timestamptz,
  counsel_name      text CHECK (counsel_name IS NULL OR length(counsel_name) BETWEEN 2 AND 120),
  counsel_reference text CHECK (counsel_reference IS NULL OR length(counsel_reference) BETWEEN 2 AND 200),
  UNIQUE (kind, locale, version),
  -- an approved version always says who recorded it, when, and whose approval it was
  CHECK (status = 'draft' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL
                              AND counsel_name IS NOT NULL AND counsel_reference IS NOT NULL))
);
-- one waiting draft per kind and language
CREATE UNIQUE INDEX starter_policy_versions_one_draft
  ON starter_policy_versions (kind, locale) WHERE status = 'draft';
-- the served version: newest approved first
CREATE INDEX starter_policy_versions_active
  ON starter_policy_versions (kind, locale, version DESC) WHERE status = 'approved';

-- Approved versions are final: counsel's approval is recorded for exactly this text, so an approved
-- row is never edited and never deleted (a change is a new version). A draft becoming approved is the
-- only update allowed (its OLD row is a draft). The one deliberate way past it is a transaction that
-- sets `academorix.starter_policy_wipe = 'on'` first (the tests' cleanup: the app role has no TRUNCATE
-- privilege on the table); nothing in the product sets it.
CREATE FUNCTION starter_policy_approved_is_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('academorix.starter_policy_wipe', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'starter_policy_versions: an approved version is final (kind %, version %)',
    OLD.kind, OLD.version USING ERRCODE = 'check_violation';
END;
$$;
CREATE TRIGGER starter_policy_approved_is_final
  BEFORE UPDATE OR DELETE ON starter_policy_versions
  FOR EACH ROW WHEN (OLD.status = 'approved')
  EXECUTE FUNCTION starter_policy_approved_is_final();

