-- people: `athletes.facts_seq`, the ordering version of the athlete snapshot published on
-- `athlete-updated` (`sourceSeq`). Pub/Sub has no order, so subscribers (development, safety)
-- keep the last applied seq per athlete and ignore an older or equal snapshot: a late
-- `photoConsent: true` can no longer undo a guardian's withdrawal.
--
-- Commit order, not a clock: every write to the athlete row or to one of its guardian links
-- raises the counter under the athlete's row lock, in the writer's own transaction (triggers, so
-- no writer can forget: consent, add, remove, suspend / reactivate, decline, invite email change,
-- transfers, scope rebase, imports). The publisher reads the seq and the data in one locked
-- read (`SELECT … FOR SHARE`), so they belong to one committed state.
--
-- RLS: athletes and guardian_links keep ENABLE + FORCE and their tenant policies; the trigger
-- functions run as the caller (SECURITY INVOKER), inside the caller's tenant context.
ALTER TABLE athletes ADD COLUMN facts_seq bigint NOT NULL DEFAULT 1;

-- A direct write to the athlete row raises it unless the statement already set it (the link
-- trigger below does, so one link write is one step).
CREATE OR REPLACE FUNCTION athletes_facts_seq_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.facts_seq IS NOT DISTINCT FROM OLD.facts_seq THEN
    NEW.facts_seq := OLD.facts_seq + 1;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER athletes_facts_seq_bump BEFORE UPDATE ON athletes
  FOR EACH ROW EXECUTE FUNCTION athletes_facts_seq_bump();

CREATE OR REPLACE FUNCTION guardian_links_facts_seq_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE athletes SET facts_seq = facts_seq + 1
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.athlete_id ELSE NEW.athlete_id END;
  RETURN NULL;
END $$;
CREATE TRIGGER guardian_links_facts_seq_bump AFTER INSERT OR UPDATE OR DELETE ON guardian_links
  FOR EACH ROW EXECUTE FUNCTION guardian_links_facts_seq_bump();
