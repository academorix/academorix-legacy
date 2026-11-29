-- people: `athletes.facts_published_seq`, the last `facts_seq` whose `athlete-updated` snapshot
-- was handed to Pub/Sub. The seq is raised in the writer's own transaction (migration 17), the
-- publish happens after commit: a crash (or a failing step) in between left subscribers with the
-- old photo consent. `facts_seq > facts_published_seq` is the durable "publish owed" marker; the
-- normal path clears it after a successful publish and a cron sweep (`people-facts-sweep`)
-- republishes what is still owed.
--
-- Marking published must not itself count as a data change: the trigger leaves the seq alone
-- when only `facts_published_seq` moves. The trigger function is replaced BEFORE the backfill,
-- or the backfill's own UPDATE would raise every existing athlete's seq and leave them all owed.
--
-- No marker table: the sweep finds the tenants with owed athletes from the partial index below
-- through `athletes_owing_facts_tenants()`. (A trigger-written marker row waited on other
-- transactions' uncommitted inserts, took part in lock cycles, and could be deleted while a
-- writer's bump was uncommitted.)
--
-- RLS: athletes keeps ENABLE + FORCE and its tenant policies; one column + a partial index.
-- The backfill runs under the migration bypass policy (as other backfills do), or it would
-- touch no row.
SELECT set_config('app.bypass_rls', 'on', false);

ALTER TABLE athletes ADD COLUMN facts_published_seq bigint NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION athletes_facts_seq_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.facts_seq IS NOT DISTINCT FROM OLD.facts_seq
     AND NEW.facts_published_seq IS NOT DISTINCT FROM OLD.facts_published_seq THEN
    NEW.facts_seq := OLD.facts_seq + 1;
  END IF;
  RETURN NEW;
END $$;

-- Existing athletes: nothing is owed (their subscribers hold what was published before).
UPDATE athletes SET facts_published_seq = facts_seq;

SELECT set_config('app.bypass_rls', '', false);

CREATE INDEX athletes_facts_owed_idx ON athletes (updated_at) WHERE facts_seq > facts_published_seq;

-- Tenants (ids only) with at least one athlete whose snapshot is owed, oldest first. Reads under
-- the bypass policy for this one statement and returns nothing but tenant ids; the sweep then
-- visits each tenant under its own RLS context.
CREATE OR REPLACE FUNCTION athletes_owing_facts_tenants(max_rows integer) RETURNS SETOF uuid
LANGUAGE plpgsql AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM athletes WHERE facts_seq > facts_published_seq
     GROUP BY tenant_id ORDER BY min(updated_at) LIMIT max_rows
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
