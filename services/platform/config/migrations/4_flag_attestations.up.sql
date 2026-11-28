-- ACA-2587: attestations record who, when and which version. Some platform flags are a person's
-- statement that something outside the code is true (`ATTESTATIONS` in @academorix/api
-- attestations.ts: `video.privacy.assessmentSigned`, `ai.anthropic.globalAssessed`). Until now they
-- were plain true / false overrides: nothing kept who attested, when, or to which text.
--
-- Every write of an attestation flag now appends one row here, in the same transaction as the
-- override and its `override_history` row (store.ts `writeAttestation`):
--
--   state       attested   the operator switched it on and confirmed the statement at `version`
--               withdrawn  it was on and the operator switched it off (or back to the default)
--   version     the version of the statement and document confirmed (attested), or the version in
--               force when it was withdrawn; 1–40 characters
--   history_id  the override_history row of the same write (its reason stays there, not here)
--   actor       the operator (usr_… as a uuid), never null: a row is only ever written by a person
--   at          when
--
-- A flag reads on only while its newest row is `attested` at the version in force; when the code's
-- version changes it reads off and the Ops console asks for it again.
--
-- Existing switches: an attestation flag already switched on before this release has no row. It is
-- read as "legacy, attested before versioning" (`attestationStatus` → legacy): no signer and no time
-- are invented for it, and it holds only while the version in force is the one versioning shipped
-- with (`legacyCovers`). Nothing is copied into this table: a config migration writes no data
-- (migrations.test.ts), and a row with a made-up actor or time would be exactly the invented
-- signer this change exists to prevent.
--
-- Global by design, like override_history: platform-operator data, never an academy's, no
-- tenant_id, read only by operators (internal.ts `listFlagAttestations`). Append-only (trigger):
-- an attestation is never edited or deleted, only followed by a newer row.
--
-- Down (by hand):
--   DROP TABLE IF EXISTS flag_attestations;
--   DROP FUNCTION IF EXISTS flag_attestations_append_only();

CREATE TABLE IF NOT EXISTS flag_attestations (
  id          uuid PRIMARY KEY,                      -- UUIDv7
  key         text NOT NULL,                         -- an ATTESTATIONS key (checked in code)
  state       text NOT NULL CHECK (state IN ('attested', 'withdrawn')),
  version     text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 40),
  history_id  uuid NOT NULL,                         -- override_history.id of the same write
  actor       uuid NOT NULL,                         -- operator user
  at          timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS flag_attestations_key_idx ON flag_attestations (key, at DESC, id DESC);
CREATE INDEX IF NOT EXISTS flag_attestations_actor_idx ON flag_attestations (actor, at DESC);

CREATE OR REPLACE FUNCTION flag_attestations_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'flag_attestations is append-only'; END $$;
DROP TRIGGER IF EXISTS flag_attestations_no_update ON flag_attestations;
CREATE TRIGGER flag_attestations_no_update BEFORE UPDATE OR DELETE ON flag_attestations
  FOR EACH ROW EXECUTE FUNCTION flag_attestations_append_only();
DROP TRIGGER IF EXISTS flag_attestations_no_truncate ON flag_attestations;
CREATE TRIGGER flag_attestations_no_truncate BEFORE TRUNCATE ON flag_attestations
  FOR EACH STATEMENT EXECUTE FUNCTION flag_attestations_append_only();
