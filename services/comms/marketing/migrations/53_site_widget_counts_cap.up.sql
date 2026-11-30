-- Widget usage counts: the origin caps held by the database too (ACA-925, SITE-T02; Sites
-- follow-ups item 8, Part 3 audit ST-2). Number 53: development tops out at 48, and 49 to 52 are
-- taken on unlanded branches (49 and 50 on the 22d board, 51 and 52 on boost branches).
--
-- site_widget_counts is keyed by `origin`, the embedding page's origin as the visitor's browser
-- sent it through the sites Worker (POST /sites/widget-seen, public, no sign-in). countWidgetEvent
-- (site-widget-keys.ts) already folds a new origin into the "other" bucket past 50 distinct
-- origins a day for one key and 200 for the whole academy, but it reads the count and then
-- inserts: two requests at once can both read 199 and both add a row, and any other writer skips
-- the code altogether. This trigger makes the same rule the table's own:
--
--   * an origin already counted that day (same key, same listed flag) keeps its row: no lock, one
--     primary-key lookup, the common case;
--   * a site named exactly on a working key's list, on a listed row, is never folded (ten per key
--     at most, the academy chose them);
--   * any other new origin is folded into "other" when the key already has 50 such origins that
--     day (its exact sites not counted), or the academy 200 distinct (key, origin) pairs for that
--     listed flag. A day's rows are only ever added, so a day already full is folded at once,
--     without waiting for anything: past the cap a flood of new origins takes no lock at all;
--   * below the cap, a new origin takes a transaction lock per academy and day, then counts again
--     under it, so concurrent new origins wait for each other and the ceiling holds under any
--     interleaving. The wait is bounded: the function runs with lock_timeout 1s, and a new
--     origin that cannot get the lock in time (or loses a deadlock check) is folded into "other"
--     instead of failing the count. "other" never needs the lock, so the cap holds either way;
--   * one lock per academy and day, and a tenant-scoped transaction (RLS) writes one academy on one
--     day (current_date is fixed for the transaction), so academy writers never hold two of them.
--     The lock key is spelled with to_char, never date::text, so DateStyle cannot split it.
--
-- The numbers mirror UNLISTED_ORIGINS_PER_DAY, UNLISTED_ORIGINS_PER_DAY_ACADEMY, OTHER_ORIGIN and
-- COUNTS_KEEP_DAYS in site-widget-keys.ts; change them together (site-widget-keys.test.ts pins
-- them to this file).
--
-- The 400-day purge: the daily marketing-widget-keys-sweep cron (sweepWidgetKeys over every known
-- academy) deletes counts older than 400 days. The table refuses a row for a future day or for a
-- day the sweep would already have deleted, so no row can be written to outlive the purge.
--
-- A counted row's key columns (tenant, day, key, origin, listed flag) never change after the
-- insert: an UPDATE cannot rename a row past the cap or move it out of the purge's reach. The
-- counter's own ON CONFLICT ... DO UPDATE changes n and last_seen_at only.
--
-- The origin is also checked for shape: "other", or a scheme and host with no path (what
-- URL.origin gives for http and https), at most 260 characters as before. Every row written so
-- far came from URL.origin of an http(s) address, so the existing rows meet it.
--
-- No personal data: origins are site addresses. Runs as the caller, so RLS applies to its reads;
-- search_path is pinned.

ALTER TABLE site_widget_counts
  ADD CONSTRAINT site_widget_counts_origin_shape
  CHECK (origin = 'other' OR origin ~ '^https?://[^/?#[:space:]]+$');

-- Whether a new origin of this key and flag would pass the day's caps (exact sites not counted
-- for the key; the academy counts every (key, origin) pair of the flag). VOLATILE on purpose: it
-- must see the rows a multi-row INSERT added before the current one, and the rows committed by
-- the lock's previous holder (each statement takes a fresh snapshot under READ COMMITTED, the
-- isolation every marketing transaction runs at).
CREATE OR REPLACE FUNCTION site_widget_counts_full(
  p_tenant uuid, p_day date, p_key text, p_listed boolean, p_exact text[]
) RETURNS boolean LANGUAGE sql VOLATILE
SET search_path = public, pg_temp AS $$
  SELECT (SELECT count(DISTINCT c.origin) FROM site_widget_counts c
           WHERE c.tenant_id = p_tenant AND c.day = p_day AND c.key_id = p_key
             AND c.listed = p_listed AND c.origin <> 'other'
             AND NOT (c.origin = ANY (p_exact))) >= 50
      OR (SELECT count(DISTINCT (c.key_id, c.origin)) FROM site_widget_counts c
           WHERE c.tenant_id = p_tenant AND c.day = p_day
             AND c.listed = p_listed AND c.origin <> 'other') >= 200
$$;

CREATE OR REPLACE FUNCTION site_widget_counts_cap() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp
SET lock_timeout = '1s' AS $$
DECLARE
  exact text[] := '{}';
BEGIN
  -- The purge's window: not a future day, not a day the 400-day sweep has already deleted.
  IF NEW.day > current_date OR NEW.day < current_date - 400 THEN
    RAISE EXCEPTION 'site_widget_counts: day % is outside the 400-day window', NEW.day
      USING ERRCODE = 'check_violation', CONSTRAINT = 'site_widget_counts_day_window';
  END IF;
  IF NEW.origin = 'other' THEN
    RETURN NEW;
  END IF;
  -- Already counted today for this key and flag: it keeps its own row.
  PERFORM 1 FROM site_widget_counts c
    WHERE c.tenant_id = NEW.tenant_id AND c.day = NEW.day AND c.key_id = NEW.key_id
      AND c.origin = NEW.origin AND c.listed = NEW.listed
    LIMIT 1;
  IF FOUND THEN
    RETURN NEW;
  END IF;
  -- The key's exact sites while it works (not revoked; not rotated, or rotated within its grace).
  SELECT coalesce(array_agg(s) FILTER (WHERE strpos(s, '*') = 0), '{}')
    INTO exact
    FROM site_widget_keys k, unnest(k.sites) AS s
   WHERE k.tenant_id = NEW.tenant_id AND k.id = NEW.key_id
     AND k.revoked_at IS NULL
     AND (k.rotated_at IS NULL OR (k.grace_until IS NOT NULL AND k.grace_until > now()));
  IF NEW.listed AND NEW.origin = ANY (exact) THEN
    RETURN NEW;
  END IF;
  -- A day already full stays full (its rows are only added): fold without taking the lock.
  IF site_widget_counts_full(NEW.tenant_id, NEW.day, NEW.key_id, NEW.listed, exact) THEN
    NEW.origin := 'other';
    RETURN NEW;
  END IF;
  -- One new origin at a time per academy and day, waiting at most lock_timeout.
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'site_widget_counts:' || NEW.tenant_id::text || ':' || to_char(NEW.day, 'YYYY-MM-DD'), 0));
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    NEW.origin := 'other';
    RETURN NEW;
  END;
  -- Count again under the lock.
  PERFORM 1 FROM site_widget_counts c
    WHERE c.tenant_id = NEW.tenant_id AND c.day = NEW.day AND c.key_id = NEW.key_id
      AND c.origin = NEW.origin AND c.listed = NEW.listed
    LIMIT 1;
  IF FOUND THEN
    RETURN NEW;
  END IF;
  IF site_widget_counts_full(NEW.tenant_id, NEW.day, NEW.key_id, NEW.listed, exact) THEN
    NEW.origin := 'other';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER site_widget_counts_cap BEFORE INSERT ON site_widget_counts
  FOR EACH ROW EXECUTE FUNCTION site_widget_counts_cap();

-- A counted row's key columns are fixed once written.
CREATE OR REPLACE FUNCTION site_widget_counts_fixed() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.day IS DISTINCT FROM OLD.day
     OR NEW.key_id IS DISTINCT FROM OLD.key_id OR NEW.origin IS DISTINCT FROM OLD.origin
     OR NEW.listed IS DISTINCT FROM OLD.listed THEN
    RAISE EXCEPTION 'site_widget_counts: a counted row keeps its academy, day, key, origin and flag'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'site_widget_counts_fixed';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER site_widget_counts_fixed BEFORE UPDATE ON site_widget_counts
  FOR EACH ROW EXECUTE FUNCTION site_widget_counts_fixed();
