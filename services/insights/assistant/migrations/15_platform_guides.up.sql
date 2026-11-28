-- Platform tours (docs/handover HARDCODED-SCAN-PLAN move 3, ACA-1540): the walkthroughs Ops manages
-- for every academy and every app: the console's section stories, the mobile stories, the What's
-- new highlights and the welcome tour. GLOBAL by design (platform content, no tenant): access is
-- code-enforced. Reads (`GET /assistant/guides/platform`) answer enabled tours to any signed-in
-- person; writes (`/assistant/operator/guides/*`) are for operators holding `platform_config`, with a
-- fresh second factor and a reason, and each is in the operator trail.
--
-- A row exists only for a tour an operator changed or adopted (the code catalogues are the seed and
-- the fallback: no row = the app shows its own tour). Deleting a row resets the tour to the code.
-- No personal data: words, picture names (brand illustrations, no words in them), scene / spotlight
-- keys, roles and module names; `updated_by` is the operator's user id.

CREATE TABLE assistant_platform_guides (
  id          text PRIMARY KEY,                 -- "console.overview.coach", "whats-new.mobile.1", "welcome.console"
  kind        text NOT NULL,                    -- story | whats_new | welcome
  app         text NOT NULL,                    -- console | mobile
  surface     text NOT NULL,
  version     int  NOT NULL,
  module      text NULL,
  audience    jsonb NOT NULL,                   -- roles / personas; [] = everyone
  sort_order  int  NOT NULL,
  enabled     boolean NOT NULL,
  href        text NULL,
  release     jsonb NULL,                       -- { number, version, date } (What's new)
  slides      jsonb NOT NULL,                   -- PlatformTourSlide[] (en + ar words, picture, scene, spotlight, cta)
  updated_by  uuid NULL,                        -- usr_… (the operator)
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT assistant_platform_guides_kind_chk CHECK (kind IN ('story', 'whats_new', 'welcome')),
  CONSTRAINT assistant_platform_guides_app_chk CHECK (app IN ('console', 'mobile')),
  CONSTRAINT assistant_platform_guides_id_chk CHECK (id ~ '^[a-z0-9.:_-]{1,64}$'),
  CONSTRAINT assistant_platform_guides_version_chk CHECK (version >= 1)
);
CREATE INDEX assistant_platform_guides_app_idx ON assistant_platform_guides (app, enabled, sort_order);
