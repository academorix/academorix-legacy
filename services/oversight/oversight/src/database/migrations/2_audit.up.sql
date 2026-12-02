-- The authority's own audit log (ACA-845; ADR 0065 decisions 1 and 3).
--
-- An authority has no tenant (ADR 0057), so its officials' actions cannot enter the tenant chain of
-- services/platform/audit. This log is Oversight's own: append-only and hash-chained per authority
-- (`UNIQUE (authority_id, seq)`: the primary key), under the same RLS dimension as the figures,
-- `app.authority_id`, set transaction-locally by `withAuthority` (authority-context.ts).
--
-- What a line holds: ids, words and codes only. The actor's user id and role (or the system), the
-- kind, a catalogue key with code-like parameters (no space fits, so never a sentence or a name), the
-- academy's register reference or `all` / `hidden`, and a reference already masked. Never a child, a
-- typed reason, a case's words or a note's text. A safeguarding line is `hidden` and has no reference.
--
-- Append-only: the policies allow SELECT and INSERT only, and a trigger refuses UPDATE and DELETE for
-- every role (a role that bypasses RLS included). Corrections are new lines. Retention (7 years,
-- ADR 0065 open question 2) is a later migration of its own.

CREATE TABLE authority_audit_lines (
  authority_id   text NOT NULL CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  seq            bigint NOT NULL CHECK (seq >= 1),
  at             timestamptz NOT NULL,
  actor_kind     text NOT NULL CHECK (actor_kind IN ('official', 'system')),
  actor_user_id  text NULL CHECK (actor_user_id ~ '^usr_[0-9A-Za-z]{1,96}$'),
  actor_role     text NULL CHECK (actor_role IN ('chairman', 'head_of_licensing', 'inspector',
                   'safeguarding_lead', 'analyst', 'technical_director', 'call_centre', 'auditor')),
  kind           text NOT NULL CHECK (kind IN ('opening', 'export', 'request', 'inspection', 'sign_in',
                   'system', 'settings', 'decision', 'enforcement', 'answer', 'read', 'refused', 'granted')),
  what_key       text NOT NULL CHECK (what_key ~ '^oversight\.audit\.[a-z0-9_.]{1,120}$'),
  what_params    jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(what_params) = 'object'),
  detail_key     text NULL CHECK (detail_key ~ '^oversight\.audit\.[a-z0-9_.]{1,120}$'),
  detail_params  jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail_params) = 'object'),
  academy_kind   text NULL CHECK (academy_kind IN ('one', 'all', 'hidden')),
  academy_ref    text NULL CHECK (academy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$'),
  reference      text NULL CHECK (reference ~ '^[A-Za-z0-9•*][A-Za-z0-9•*._/-]{0,63}$'),
  prev_hash      text NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  hash           text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (authority_id, seq),
  CHECK ((actor_kind = 'official') = (actor_user_id IS NOT NULL AND actor_role IS NOT NULL)),
  CHECK (actor_kind = 'official' OR (actor_user_id IS NULL AND actor_role IS NULL)),
  CHECK ((academy_kind IS NOT DISTINCT FROM 'one') = (academy_ref IS NOT NULL)),
  CHECK (academy_kind IS DISTINCT FROM 'hidden' OR reference IS NULL)
);

CREATE INDEX authority_audit_lines_at ON authority_audit_lines (authority_id, at DESC);
CREATE INDEX authority_audit_lines_academy ON authority_audit_lines (authority_id, academy_ref)
  WHERE academy_ref IS NOT NULL;
CREATE INDEX authority_audit_lines_actor ON authority_audit_lines (authority_id, actor_user_id)
  WHERE actor_user_id IS NOT NULL;

ALTER TABLE authority_audit_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE authority_audit_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY authority_audit_lines_read ON authority_audit_lines FOR SELECT
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY authority_audit_lines_append ON authority_audit_lines FOR INSERT
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));

CREATE FUNCTION authority_audit_lines_append_only() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'authority_audit_lines is append-only'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER authority_audit_lines_no_change
  BEFORE UPDATE OR DELETE ON authority_audit_lines
  FOR EACH ROW EXECUTE FUNCTION authority_audit_lines_append_only();

CREATE TRIGGER authority_audit_lines_no_truncate
  BEFORE TRUNCATE ON authority_audit_lines
  FOR EACH STATEMENT EXECUTE FUNCTION authority_audit_lines_append_only();
