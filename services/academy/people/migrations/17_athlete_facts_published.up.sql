-- people: `athletes.facts_published_seq`, the last `facts_seq` whose `athlete-updated` snapshot
-- was handed to Pub/Sub. The seq is raised in the writer's own transaction (migration 16), the
-- publish happens after commit: a crash (or a failing step) in between left subscribers with the
-- old photo consent. `facts_seq > facts_published_seq` is the durable "publish owed" marker; the
-- normal path clears it after a successful publish and a cron sweep (`people-facts-sweep`)
-- republishes what is still owed.
--
-- Marking published must not itself count as a data change: the trigger leaves the seq alone
-- when only `facts_published_seq` moves.
--
-- RLS: athletes keeps ENABLE + FORCE and its tenant policies; one column + a partial index;
-- facts_owed_tenants is global (tenant ids only).
ALTER TABLE athletes ADD COLUMN facts_published_seq bigint NOT NULL DEFAULT 0;
-- Existing athletes: nothing is owed (their subscribers hold what was published before).
UPDATE athletes SET facts_published_seq = facts_seq;

CREATE OR REPLACE FUNCTION athletes_facts_seq_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.facts_seq IS NOT DISTINCT FROM OLD.facts_seq
     AND NEW.facts_published_seq IS NOT DISTINCT FROM OLD.facts_published_seq THEN
    NEW.facts_seq := OLD.facts_seq + 1;
  END IF;
  RETURN NEW;
END $$;

CREATE INDEX athletes_facts_owed_idx ON athletes (updated_at) WHERE facts_seq > facts_published_seq;

-- Which tenants have athletes owing a publish. Global by design (tenant ids only, like
-- sweep_schedule: no PII, no RLS), so the sweep can find them without a tenant context; it then
-- visits each tenant under its own RLS context.
CREATE TABLE facts_owed_tenants (
  tenant_id uuid PRIMARY KEY,
  since     timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION athletes_facts_owed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.facts_seq > NEW.facts_published_seq THEN
    INSERT INTO facts_owed_tenants (tenant_id) VALUES (NEW.tenant_id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER athletes_facts_owed AFTER INSERT OR UPDATE ON athletes
  FOR EACH ROW EXECUTE FUNCTION athletes_facts_owed();

