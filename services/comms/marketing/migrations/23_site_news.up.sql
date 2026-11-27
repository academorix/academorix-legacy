-- News on an academy website (sites revamp, canvas SiteNews, SiteNewsPost, SiteNewsMore; 15 Nov 2026).
-- Number 23: 17 and 20 were taken by other lanes of the same build, 18, 19 and 21 left for theirs;
-- re-check at merge.
--
-- site_news_posts: the academy's own short posts (`site-news.ts`), written by website editors in
-- the Website editor and shown on /news, /news/<slug> and in a news section. A post publishes on
-- its own button or at a set time, apart from the site's publish; a scheduled post is public once
-- its time has come (decided at read, no job).
--
--   id            `nws_…` (random, 12 base64url characters)
--   slug          the address part (`/news/<slug>`), unique per academy, fixed once first published
--   status        draft | scheduled | published
--   title, body   the academy's words per language (jsonb SiteText); body in the editor's markup
--   topic         a topic word (academy, camps, results, events) or a sport key of the registry
--   cover, images site pictures (`img_…` keys of site_images, with who is in each); the athlete tags
--                 of a picture of athletes are internal and never leave the API
--   author        a staff member (`stf_…` ref) and the name and role line the editor typed; shown on
--                 the site only while that person's own "Show me on the academy website" is yes
--   links         up to two buttons under the post (label per language, href)
--   publish_at    when a scheduled post goes live
--   published_at  when it first went live (the date on the post)
--   created_by, updated_by   members (user ids; names are read per request, never stored)
--
-- Personal data: user ids only, and a staff ref. Content: the academy's own public words. Never a
-- family's or athlete's data (the picture rule keeps tagged athletes internal). Tenant-owned: RLS
-- ENABLE + FORCE with the tenant policy (template: tenantTableSql); tenant erasure deletes it with
-- the academy.

CREATE TABLE site_news_posts (
  tenant_id    uuid NOT NULL,
  id           text NOT NULL,
  slug         text NOT NULL CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{0,78}[a-z0-9])?$'),
  status       text NOT NULL CHECK (status IN ('draft', 'scheduled', 'published')),
  title        jsonb NOT NULL DEFAULT '{}'::jsonb,
  topic        text NOT NULL,
  body         jsonb NOT NULL DEFAULT '{}'::jsonb,
  cover        jsonb NULL,
  images       jsonb NOT NULL DEFAULT '[]'::jsonb,
  author       jsonb NULL,
  links        jsonb NOT NULL DEFAULT '[]'::jsonb,
  publish_at   timestamptz NULL,
  published_at timestamptz NULL,
  version      integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by   uuid NOT NULL,
  updated_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, slug),
  CHECK (status <> 'scheduled' OR publish_at IS NOT NULL)
);
CREATE INDEX site_news_posts_public_idx ON site_news_posts (tenant_id, published_at DESC)
  WHERE status <> 'draft';
CREATE INDEX site_news_posts_recent_idx ON site_news_posts (tenant_id, updated_at DESC);

ALTER TABLE site_news_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_news_posts FORCE ROW LEVEL SECURITY;
CREATE POLICY site_news_posts_tenant_isolation ON site_news_posts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_news_posts_migration_bypass ON site_news_posts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
