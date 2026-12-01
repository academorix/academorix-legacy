-- ACA-2851 r4 (CTO Idris 29 Nov 2026, FIG-88): the roll ledger's retire list. The ledger (migration 4) is append-only
-- even for its owner, so once the deploy-time migration-order guard blocks, one bad record (a forged file list, a writer
-- fault, a row a later reader cannot parse) would block every deploy for ever. A retire names one record of this
-- environment (its id and digest), a reason, a proposer and a SECOND approver, with both people's SSH signatures over
-- that exact retire (services/platform/config/deploy-retire.ts); from then on GET /internal/deploy/rolls serves the
-- record as retired and the guard ignores it, saying so (apps/academorix/docs/src/internal/runbooks/ci.md 8a). Written only through
-- POST /internal/deploy/retires with DeployGuardToken.
--
-- Number 5: config's migrations end at 3 on development and at 4 on feat/aca-2851-migration-order-gate-2026-11-29
-- (f5efb14b27, 4_deploy_roll_ledger); the open branch feat/aca-2587-attestation-versions-2026-11-29 (b7b50bda35) also
-- carries a config 4 (4_flag_attestations). 5 is the next free number above both. Whichever 4 lands second renumbers
-- above 5 (the merge-time gate refuses it otherwise); this file never moves once it has run anywhere.
--
-- r7 (CTO Idris 29 Nov 2026, before this file ran anywhere: no environment has applied it, and only the unmerged
-- ACA-2851 branches r4 to r8 carry it, none of them in development, main or staging; the number stays 5 and no new
-- migration is added): a key's identity is its CANONICAL key material, the SHA-256 of the 32 Ed25519 bytes with the sign
-- bit (the top bit of byte 31) cleared (deploy-retire-signature.ts `canonicalKeyBytes`, `keyMaterialOf`). It is stored
-- next to each side's fingerprint, and the two must differ. The same 32 bytes listed as `ssh-ed25519` under one name and
-- as `sk-ssh-ed25519@openssh.com` under another are one key, and so are A and -A (one y, the two x): they come from the
-- private scalars a and -a, so one person holds both. The two-people CHECK below refuses them as proposer and approver
-- because their stored materials are equal. A key reaches this table only when it is the canonical encoding of an
-- Ed25519 point that is on the curve and in the prime-order subgroup (deploy-retire-signature.ts, the on-curve and
-- subgroup check), because under cofactored verification A's scalar also signs for A + T (T of small order): one person
-- with two keys. Only ssh-ed25519 and sk-ssh-ed25519@openssh.com keys reach this table (every other key type is refused
-- before). And a retire is bound to its record by the table too, not only by the store: (record_id, env, record_digest)
-- references the record's own id, environment and digest, so no insert can retire a record of another environment or
-- name another digest.
--
-- A platform table, not tenant data, like the ledger: record ids, digests, a reason typed by staff, the two people's
-- handles (deploy-retire-approvers.ts), their SSH key fingerprints and signatures (public, kept so a retire can be
-- verified again later). No academy, no token, no secret, no tenant column.
--
-- Append-only for everyone, the table owner included (the ledger's own trigger function), RLS ENABLE + FORCE with
-- policies keyed on the ledger store's app.deploy_ledger setting (deploy-ledger-store.ts, the only place that sets it):
-- visible under 'read', 'write' and 'retire'; insertable only under 'retire'. Under 'retire' the store may also SELECT
-- ledger records (to bind a retire to one, INSERT … SELECT) but never insert one: no policy below admits that. No policy
-- allows changing or removing a row. No data is inserted here.

-- The key the retire's foreign key names (id alone is already unique; a ledger holds one row per roll).
ALTER TABLE deploy_rolls ADD CONSTRAINT deploy_rolls_id_env_digest UNIQUE (id, env, digest);

CREATE TABLE deploy_roll_retires (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id          bigint NOT NULL,
  env                text NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  record_digest      text NOT NULL CHECK (record_digest ~ '^[0-9a-f]{64}$'),  -- the record's digest when retired
  reason             text NOT NULL CHECK (length(reason) BETWEEN 10 AND 500 AND reason ~ '^[ -~]+$'),
  issued_at          timestamptz NOT NULL,                                    -- when the two people signed it
  proposer           text NOT NULL CHECK (proposer ~ '^[a-z][a-z0-9-]{1,31}$'),
  approver           text NOT NULL CHECK (approver ~ '^[a-z][a-z0-9-]{1,31}$'),
  proposer_key       text NOT NULL CHECK (proposer_key ~ '^SHA256:[A-Za-z0-9+/]{43}$'),
  approver_key       text NOT NULL CHECK (approver_key ~ '^SHA256:[A-Za-z0-9+/]{43}$'),
  proposer_key_material text NOT NULL CHECK (proposer_key_material ~ '^SHA256:[A-Za-z0-9+/]{43}$'), -- sign bit cleared
  approver_key_material text NOT NULL CHECK (approver_key_material ~ '^SHA256:[A-Za-z0-9+/]{43}$'),
  proposer_signature text NOT NULL CHECK (length(proposer_signature) BETWEEN 1 AND 4096),
  approver_signature text NOT NULL CHECK (length(approver_signature) BETWEEN 1 AND 4096),
  recorded_at        timestamptz NOT NULL DEFAULT now(),
  -- Two different people with two different keys: self-approval is refused here too, not only by the endpoint. Two
  -- keys are different only when their canonical key material differs (one key under two type prefixes, or as A and
  -- -A, is one key).
  CONSTRAINT deploy_roll_retires_two_people CHECK (
    proposer <> approver AND proposer_key <> approver_key AND proposer_key_material <> approver_key_material
  ),
  CONSTRAINT deploy_roll_retires_one_per_record UNIQUE (record_id),
  CONSTRAINT deploy_roll_retires_record FOREIGN KEY (record_id, env, record_digest)
    REFERENCES deploy_rolls (id, env, digest)
);

CREATE TRIGGER deploy_roll_retires_no_update BEFORE UPDATE OR DELETE ON deploy_roll_retires
  FOR EACH ROW EXECUTE FUNCTION deploy_ledger_append_only();
CREATE TRIGGER deploy_roll_retires_no_truncate BEFORE TRUNCATE ON deploy_roll_retires
  FOR EACH STATEMENT EXECUTE FUNCTION deploy_ledger_append_only();

ALTER TABLE deploy_roll_retires ENABLE ROW LEVEL SECURITY;
ALTER TABLE deploy_roll_retires FORCE ROW LEVEL SECURITY;

CREATE POLICY deploy_roll_retires_read ON deploy_roll_retires FOR SELECT
  USING (current_setting('app.deploy_ledger', true) IN ('read', 'write', 'retire'));
CREATE POLICY deploy_roll_retires_append ON deploy_roll_retires FOR INSERT
  WITH CHECK (current_setting('app.deploy_ledger', true) = 'retire');
-- The retire path reads the record it binds to (an extra permissive SELECT policy; migration 4 is never edited).
CREATE POLICY deploy_rolls_read_for_retire ON deploy_rolls FOR SELECT
  USING (current_setting('app.deploy_ledger', true) = 'retire');
