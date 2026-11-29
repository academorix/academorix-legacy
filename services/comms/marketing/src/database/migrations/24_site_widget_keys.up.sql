-- Publishable widget keys and their allowed sites (sites revamp, study 03-embed-widgets §8 to §10,
-- canvas EmbedKeys / EmbedSnippet / EmbedUsage / EmbedMap, 15 Nov 2026). Number 24: 17, 20 and 22
-- are other lanes of the same build, 18, 19 and 21 left for theirs; re-check at merge.
--
-- site_widget_keys: an academy's publishable keys (`site-widget-keys.ts`). A key is public (it sits
-- in the page source of the academy's own sites) and names the academy only; it lets the sites
-- Worker open `frame-ancestors` to an embedding page whose origin is on `sites`.
--
--   id            `wk_…` (random, 12 base64url characters)
--   name          what the academy calls it ("Main website")
--   kind          live | test (a test key also allows http://localhost:<port>)
--   key           the whole key `pk_<kind>_ae1_<32 base64url>`: public, unique everywhere
--   sites         allowed sites: exact origins or one-level wildcards (`https://*.example.com`),
--                 at most 10, normalised by normaliseWidgetSite (@academorix/domain)
--   dismissed     hosts the academy said are "Not ours" (no "seen on" warning for them)
--   grace_until   a rotated key keeps working until then (null = rotated with no grace or not rotated)
--   rotated_at, rotated_to, rotated_by   the rotation (the key that replaced it)
--   revoked_at, revoked_by   stopped at once (a revoke, or "Stop it now")
--   last_used_at  the last time a widget opened with it (throttled to one write in 5 minutes)
--   created_by    a member (user id; names are read per request, never stored)
--
-- site_widget_counts: widget usage per day (canvas EmbedUsage): how many times a widget opened on
-- an embedding site (`origin`, the page's origin as the browser sent it) with a key, and the steps
-- the frames count. Totals per site address only:
-- no IP, no visitor id, no cookie, nothing about a person. `listed` = the site was on the key's
-- list (false: visitors there got the link to the academy's site, "seen on a site not on your
-- list"). Kept 400 days.
--
-- Personal data: user ids only. Tenant-owned: RLS ENABLE + FORCE with the tenant policy; tenant
-- erasure deletes both tables with the academy. Stored in the UAE region like every marketing table.

CREATE TABLE site_widget_keys (
  tenant_id     uuid NOT NULL,
  id            text NOT NULL,
  name          text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  kind          text NOT NULL CHECK (kind IN ('live', 'test')),
  key           text NOT NULL CHECK (key ~ '^pk_(live|test)_[a-z]{2}[0-9]_[A-Za-z0-9_-]{32}$'),
  sites         text[] NOT NULL DEFAULT '{}' CHECK (cardinality(sites) <= 10),
  dismissed     text[] NOT NULL DEFAULT '{}',
  grace_until   timestamptz NULL,
  rotated_at    timestamptz NULL,
  rotated_to    text NULL,
  rotated_by    uuid NULL,
  revoked_at    timestamptz NULL,
  revoked_by    uuid NULL,
  last_used_at  timestamptz NULL,
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (key)
);
CREATE INDEX site_widget_keys_tenant_idx ON site_widget_keys (tenant_id, created_at DESC);

ALTER TABLE site_widget_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_widget_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY site_widget_keys_tenant_isolation ON site_widget_keys
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_widget_keys_migration_bypass ON site_widget_keys
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE site_widget_counts (
  tenant_id     uuid NOT NULL,
  day           date NOT NULL,
  key_id        text NOT NULL,
  origin        text NOT NULL CHECK (length(origin) BETWEEN 1 AND 260),
  widget        text NOT NULL CHECK (widget ~ '^[a-z-]{1,24}$'),
  listed        boolean NOT NULL,
  -- 'book': "Book a place" pressed in a widget frame, counted like a timetable filter (no person, no IP)
  event         text NOT NULL CHECK (event IN ('view', 'filter', 'book', 'started', 'sent', 'confirmed')),
  n             integer NOT NULL DEFAULT 0 CHECK (n >= 0),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, day, key_id, origin, widget, listed, event)
);
CREATE INDEX site_widget_counts_key_idx ON site_widget_counts (tenant_id, key_id, last_seen_at DESC);

ALTER TABLE site_widget_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_widget_counts FORCE ROW LEVEL SECURITY;
CREATE POLICY site_widget_counts_tenant_isolation ON site_widget_counts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_widget_counts_migration_bypass ON site_widget_counts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
