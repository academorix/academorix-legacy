-- website content bridge (Ops > Website > Pages, Structure, Redirects, Activity). The words stay in Sanity;
-- this migration only adds what Ops itself owns. All tables are GLOBAL (Academorix's own site, no tenant):
-- access is code-enforced behind the roster capability `website`; the public reads answer only what a
-- visitor-facing edge needs. No personal data: operator user ids on who added or scheduled only.

-- The redirects the landing edge applies. `from_path` and `to_path` are site paths (`to_path` may also be an
-- absolute https address); `locales` = the same redirect applies under /ar and /ru. Seeded from the redirects
-- that lived in apps/web/next.config.mjs (created_by NULL = from the site's own configuration).
CREATE TABLE website_redirects (
  id          uuid PRIMARY KEY,
  from_path   text NOT NULL,
  to_path     text NOT NULL,
  status      int  NOT NULL,
  locales     boolean NOT NULL,
  created_by  uuid NULL,
  created_at  timestamptz NOT NULL,
  updated_by  uuid NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT website_redirects_status_chk CHECK (status IN (301, 302)),
  CONSTRAINT website_redirects_distinct_chk CHECK (from_path <> to_path)
);
CREATE UNIQUE INDEX website_redirects_from_idx ON website_redirects (from_path);

-- Counted by the public edge, no personal data: what the site served from a fallback, and how often a
-- redirect was used. One row per kind, path, language and day.
CREATE TABLE website_content_counts (
  kind        text NOT NULL,
  path        text NOT NULL,
  locale      text NOT NULL,
  day         date NOT NULL,
  hits        int  NOT NULL,
  first_at    timestamptz NOT NULL,
  last_at     timestamptz NOT NULL,
  PRIMARY KEY (kind, path, locale, day)
);
CREATE INDEX website_content_counts_day_idx ON website_content_counts (day DESC);

-- A page publish an operator scheduled (Dubai time is shown by the screen; stored as an instant). The cron
-- publishes what is due and removes the row. One schedule per page.
CREATE TABLE website_page_schedules (
  doc_type    text NOT NULL,
  slug        text NOT NULL,
  publish_at  timestamptz NOT NULL,
  locales     text[] NOT NULL,
  scheduled_by uuid NOT NULL,
  scheduled_at timestamptz NOT NULL,
  PRIMARY KEY (doc_type, slug)
);
CREATE INDEX website_page_schedules_due_idx ON website_page_schedules (publish_at);

INSERT INTO website_redirects (id, from_path, to_path, status, locales, created_by, created_at, updated_by, updated_at) VALUES
  (gen_random_uuid(), '/solutions/parents', '/solutions/families', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/solutions/academy-groups', '/enterprise', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/features', '/product', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/product/money', '/product/payments', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/product/families', '/product/messaging', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/product/safety', '/safety', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/product/ai', '/ai', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/solutions/sports-authorities', '/oversight', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/sports/other', '/sports#your-sport', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/resources/blog/parent-communication-without-the-message-storm', '/resources/blog/family-communication-without-the-message-storm', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/resources/guides/parent-communication-playbook', '/resources/guides/family-communication-playbook', 301, true, NULL, now(), NULL, now()),
  (gen_random_uuid(), '/resources/status', 'https://status.academorix.com', 301, true, NULL, now(), NULL, now());
