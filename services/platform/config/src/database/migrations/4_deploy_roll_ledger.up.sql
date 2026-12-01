-- ACA-2851 r3 (CTO Idris 29 Nov 2026, FIG-88): the per-environment roll ledger. After every SUCCESSFUL backend roll a
-- deploy path (backend.yml, packages/academorix/cli/src/core/scripts/box/academorix-deploy, packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh) appends one record through
-- POST /internal/deploy/rolls: the released commit, Encore's deploy id, and for every database the exact migration files
-- that commit carries (file name + SHA-256 of the contents, stored once per distinct set in deploy_roll_trees) with the
-- applied version this server read from that database at that moment. The deploy-time migration-order guard reads the
-- records back (GET /internal/deploy/rolls) as each database's applied set: Encore keeps one schema_migrations row per
-- database, so the files that ran cannot be read anywhere else.
--
-- Number 4: config's migrations end at 3 on development and on this branch; staging (d144cdce92) has applied 3 and
-- production (a69f0d87c1) 2. The open branch feat/aca-2587-attestation-versions-2026-11-29 also carries a config 4
-- (4_flag_attestations); whichever of the two lands second renumbers (the merge-time gate refuses the other).
--
-- A platform table, not tenant data: one row per roll of THIS environment (every Encore environment has its own config
-- database), written and read only by the deploy paths with DeployGuardToken. It holds commit shas, Encore deploy ids,
-- migration file names, SHA-256 hashes and version numbers: no academy, person, token or secret. So it has no
-- tenant column and no academy ever reads it.
--
-- RLS ENABLE + FORCE all the same, so that no other query of the config service can see or write a row: Encore gives
-- the service one database role, so "the deploy role" is the ledger store's own transaction, which sets
-- app.deploy_ledger to 'read' or 'write' (deploy-ledger-store.ts, the only place that sets it). With the setting absent
-- a query sees no row and can insert none. No policy allows changing or removing a row, and the triggers below refuse
-- that for everyone, the table owner included: the ledger is append-only. No data is inserted here.
CREATE TABLE deploy_roll_trees (
  digest      text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),  -- SHA-256 of the sorted [[file, sha256], …]
  files       jsonb NOT NULL CHECK (jsonb_typeof(files) = 'array'), -- [{ file, sha256 }], sorted by file name
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE deploy_rolls (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,      -- the ledger's order
  env         text NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  sha         text NOT NULL CHECK (sha ~ '^[0-9a-f]{40}$'),         -- the build that served the POST
  deploy_id   text NOT NULL CHECK (length(deploy_id) BETWEEN 1 AND 200),
  writer      text NOT NULL CHECK (writer IN ('ci', 'box', 'hand')),
  digest      text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),      -- the content digest the writer compares
  databases   jsonb NOT NULL CHECK (jsonb_typeof(databases) = 'array'), -- [{ name, tree, files, applied, dirty, state }]
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deploy_rolls_one_per_deploy UNIQUE (deploy_id)
);
CREATE INDEX deploy_rolls_env_idx ON deploy_rolls (env, id);

CREATE OR REPLACE FUNCTION deploy_ledger_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'the deploy roll ledger is append-only'; END $$;
CREATE TRIGGER deploy_rolls_no_update BEFORE UPDATE OR DELETE ON deploy_rolls
  FOR EACH ROW EXECUTE FUNCTION deploy_ledger_append_only();
CREATE TRIGGER deploy_rolls_no_truncate BEFORE TRUNCATE ON deploy_rolls
  FOR EACH STATEMENT EXECUTE FUNCTION deploy_ledger_append_only();
CREATE TRIGGER deploy_roll_trees_no_update BEFORE UPDATE OR DELETE ON deploy_roll_trees
  FOR EACH ROW EXECUTE FUNCTION deploy_ledger_append_only();
CREATE TRIGGER deploy_roll_trees_no_truncate BEFORE TRUNCATE ON deploy_roll_trees
  FOR EACH STATEMENT EXECUTE FUNCTION deploy_ledger_append_only();

ALTER TABLE deploy_rolls ENABLE ROW LEVEL SECURITY;
ALTER TABLE deploy_rolls FORCE ROW LEVEL SECURITY;
ALTER TABLE deploy_roll_trees ENABLE ROW LEVEL SECURITY;
ALTER TABLE deploy_roll_trees FORCE ROW LEVEL SECURITY;

CREATE POLICY deploy_rolls_read ON deploy_rolls FOR SELECT
  USING (current_setting('app.deploy_ledger', true) IN ('read', 'write'));
CREATE POLICY deploy_rolls_append ON deploy_rolls FOR INSERT
  WITH CHECK (current_setting('app.deploy_ledger', true) = 'write');
CREATE POLICY deploy_roll_trees_read ON deploy_roll_trees FOR SELECT
  USING (current_setting('app.deploy_ledger', true) IN ('read', 'write'));
CREATE POLICY deploy_roll_trees_append ON deploy_roll_trees FOR INSERT
  WITH CHECK (current_setting('app.deploy_ledger', true) = 'write');
