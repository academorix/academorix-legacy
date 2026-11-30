// node --test packages/academorix/cli/__tests__/structure/layout-naming.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  kebabOf,
  kindSuffixFindings,
  namingFindings,
} from "../../src/core/structure/functions/layout-naming.function.mjs";
import { findUnits } from "../../src/core/structure/functions/layout-units.function.mjs";

const bad = (files, opts = {}) => namingFindings({ files, ...opts }).map((f) => f.path);

test("kebabOf spells a name the way the standard wants it", () => {
  assert.equal(kebabOf("FooBar_baz"), "foo-bar-baz");
  assert.equal(kebabOf("schemaTypes"), "schema-types");
  assert.equal(kebabOf("LICENSE.md"), "license.md");
});

test("lowercase kebab-case folders and files pass, dotted <name>.<kind>.<ext> included", () => {
  assert.deepEqual(
    bad([
      "apps/academorix/console/src/functions/format-money.function.ts",
      "apps/academorix/console/src/components/card/card.props.ts",
      "apps/academorix/console/src/components/card/__tests__/card.test.tsx",
      "packages/figentra/db/src/core/functions/hash-id.function.ts",
      "services/academorix/attendance/src/modules/marks/actions/list-marks.action.ts",
      "apps/academorix/landing/public/images/logo@2x.png",
      "apps/academorix/console/next-env.d.ts",
      "apps/academorix/console/README.md",
      "apps/academorix/console/CHANGELOG.md",
    ]),
    [],
  );
});

test("an uppercase, camelCase or underscore name is one finding per folder and per file", () => {
  const f = namingFindings({
    files: [
      "apps/academorix/cms/schemaTypes/a.ts",
      "apps/academorix/cms/schemaTypes/b.ts",
      "apps/academorix/cms/src/functions/Format_Money.function.ts",
      "packages/figentra/db/src/core/helper_file.ts",
      "apps/academorix/mobile/store/APP-PRIVACY.md",
    ],
  });
  assert.deepEqual(
    f.map((x) => x.path),
    [
      "apps/academorix/cms/schemaTypes",
      "apps/academorix/cms/src/functions/Format_Money.function.ts",
      "packages/figentra/db/src/core/helper_file.ts",
      "apps/academorix/mobile/store/APP-PRIVACY.md",
    ],
  );
  assert.ok(f.every((x) => x.rule === "naming"));
  assert.match(f[0].message, /schema-types/);
  assert.match(f[1].message, /format-money\.function\.ts/);
});

test("framework-required names pass only through the explicit lists", () => {
  assert.deepEqual(
    bad([
      // Expo Router and Next.js
      "apps/academorix/mobile/src/app/_layout.tsx",
      "apps/academorix/mobile/src/app/+not-found.tsx",
      "apps/academorix/mobile/src/app/(tabs)/index.tsx",
      "apps/academorix/mobile/src/app/athletes/[athleteId].tsx",
      "apps/academorix/landing/src/app/[locale]/[...slug]/page.tsx",
      "apps/academorix/landing/src/app/@modal/page.tsx",
      // a Next.js route folder named like its URL, below app/
      "apps/academorix/landing/src/app/llms.txt/route.ts",
      "apps/academorix/landing/src/app/.well-known/security.txt/route.ts",
      // Encore
      "services/academorix/attendance/encore.service.ts",
      "services/academorix/attendance/src/database/migrations/1_attendance.up.sql",
      // Tauri and native projects
      "apps/academorix/console/src-tauri/Cargo.toml",
      "apps/academorix/console/src-tauri/src/main_window.rs",
      "apps/academorix/mobile/ios/Pods/Manifest.lock",
      "apps/academorix/mobile/modules/camera/ExpoCameraModule.swift",
      // locale files, licence texts, versioned public folders, dotfiles, test support folders
      "packages/figentra/i18n/locales/pt-BR.json",
      "packages/integrations/wordpress/languages/academorix-widgets-de_DE.po",
      "apps/academorix/sites/public/fonts/LICENSE-barlow.txt",
      "packages/figentra/theming/LICENSES/heroui-presets-APACHE-2.0.txt",
      "apps/academorix/sites/public/embed/v1.2.0/embed.js",
      "apps/academorix/console/.gitignore",
      "apps/academorix/console/src/__fixtures__/athletes.json",
      "apps/academorix/landing/public/_headers",
      // generated outputs are named by their tool
      "packages/academorix/api/src/generated/encore/calendar_sync.ts",
    ]),
    [],
  );
});

test("upper-case doc names: only README, AGENTS, CHANGELOG, LICENSE, SECURITY, CONTRIBUTING and CLAUDE (CTO, 30 Nov)", () => {
  const ok = [
    "README.md",
    "AGENTS.md",
    "CHANGELOG.md",
    "LICENSE",
    "SECURITY.md",
    "CONTRIBUTING.md",
    "CLAUDE.md",
  ];
  assert.deepEqual(bad(ok.map((n) => `apps/academorix/docs/src/internal/runbooks/${n}`)), []);
  assert.deepEqual(
    bad([
      "apps/academorix/docs/TRANSLATIONS.md",
      "apps/academorix/docs/src/internal/runbooks/TESTING.md",
      "apps/academorix/docs/src/internal/standards/AI.md",
      "packages/figentra/db/SPEC.md",
    ]),
    [
      "apps/academorix/docs/TRANSLATIONS.md",
      "apps/academorix/docs/src/internal/runbooks/TESTING.md",
      "apps/academorix/docs/src/internal/standards/AI.md",
      "packages/figentra/db/SPEC.md",
    ],
  );
});

test("a Claude Design board and a frozen legal version keep the names their tool and their hashes give them", () => {
  assert.deepEqual(
    bad([
      "apps/academorix/docs/src/internal/product/design/ai-look/CoachReport.dc.html",
      "apps/academorix/landing/scripts/land-shots-src/boards/LandHero.dc.html",
      "apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md",
      "apps/academorix/docs/src/internal/policies/legal/v1.0.1/SHA256SUMS",
    ]),
    [],
  );
  assert.deepEqual(
    bad([
      "apps/academorix/docs/src/internal/product/design/ai-look/CoachReport.html",
      "apps/academorix/docs/src/internal/policies/legal/CHANGES.md",
      "apps/academorix/docs/src/internal/policies/SHA256SUMS",
    ]),
    [
      "apps/academorix/docs/src/internal/product/design/ai-look/CoachReport.html",
      "apps/academorix/docs/src/internal/policies/legal/CHANGES.md",
      "apps/academorix/docs/src/internal/policies/SHA256SUMS",
    ],
  );
});

test("the same names outside their framework are findings", () => {
  assert.deepEqual(
    bad([
      "apps/academorix/console/src/components/My_Layout.tsx",
      "apps/academorix/console/src/functions/pt-BR.json",
      "apps/academorix/console/src/functions/ExpoCameraModule.ts",
      "apps/academorix/console/src/functions/1_attendance_x.sql",
      "packages/figentra/db/src/core/Readme.md",
    ]),
    [
      "apps/academorix/console/src/components/My_Layout.tsx",
      "apps/academorix/console/src/functions/pt-BR.json",
      "apps/academorix/console/src/functions/ExpoCameraModule.ts",
      "apps/academorix/console/src/functions/1_attendance_x.sql",
      "packages/figentra/db/src/core/Readme.md",
    ],
  );
});

test("a service module is the snake_case namespace of its settings: only directly under src/modules", () => {
  assert.deepEqual(
    bad([
      "services/academorix/calendar-sync/src/modules/calendar_sync/actions/sync.action.ts",
      "services/academorix/calendar-sync/src/modules/calendar_sync/calendar_sync.settings.ts",
    ]),
    [],
  );
  assert.deepEqual(
    bad([
      "services/academorix/calendar-sync/src/modules/calendar_sync/actions/sync_now.action.ts",
      "services/academorix/calendar-sync/src/modules/calendar_sync/Calendar.settings.ts",
      "services/academorix/calendar-sync/src/modules/calendar_sync/some_folder/a.ts",
    ]),
    [
      "services/academorix/calendar-sync/src/modules/calendar_sync/actions/sync_now.action.ts",
      "services/academorix/calendar-sync/src/modules/calendar_sync/Calendar.settings.ts",
      "services/academorix/calendar-sync/src/modules/calendar_sync/some_folder",
    ],
  );
});

test("only the code roots are read, and a foreign (Python) unit follows its language", () => {
  assert.deepEqual(
    bad(["docs/Some_Doc.md", "infra/Gcp_App/main.tf", ".github/Workflows/X.yml"]),
    [],
  );
  const files = [
    "workers/vision/video-analysis/pyproject.toml",
    "workers/vision/video-analysis/worker/Some_Thing.py",
  ];
  const units = findUnits(files);
  assert.deepEqual(bad(files, { skipUnits: units.filter((u) => u.python).map((u) => u.path) }), []);
  assert.deepEqual(bad(files), ["workers/vision/video-analysis/worker/Some_Thing.py"]);
});

const kind = (files) =>
  kindSuffixFindings({ files, units: findUnits(files) }).map((f) => `${f.path}: ${f.message}`);

test("a code file in a kind folder carries its kind", () => {
  assert.deepEqual(
    kind([
      "services/academorix/people/encore.service.ts",
      "services/academorix/people/src/modules/people/actions/add-person.action.ts",
      "services/academorix/people/src/modules/people/actions/api.ts",
      "services/academorix/people/src/modules/people/actions/nested/deep.ts",
      "services/academorix/people/src/modules/people/functions/format.function.ts",
      "services/academorix/people/src/modules/people/listeners/on-added.ts",
      "services/academorix/people/src/modules/people/events/person-added.event.ts",
      "services/academorix/people/src/modules/people/services/people-store.ts",
      "services/academorix/people/src/database/seeders/demo-data.ts",
      "apps/academorix/console/src/constants/limits.ts",
      "apps/academorix/console/src/stores/session.store.ts",
      "apps/academorix/console/src/build/bundle-meta.ts",
    ]),
    [
      "services/academorix/people/src/modules/people/actions/api.ts: a file in actions/ is named <name>.action.ts",
      "services/academorix/people/src/modules/people/actions/nested/deep.ts: a file in actions/ is named <name>.action.ts",
      "services/academorix/people/src/modules/people/listeners/on-added.ts: a file in listeners/ is named <name>.listener.ts",
      "services/academorix/people/src/modules/people/services/people-store.ts: a file in services/ is named <name>.service.ts",
      "services/academorix/people/src/database/seeders/demo-data.ts: a file in seeders/ is named <name>.seeder.ts",
      "apps/academorix/console/src/constants/limits.ts: a file in constants/ is named <name>.constant.ts",
      "apps/academorix/console/src/build/bundle-meta.ts: a file in build/ is named <name>.plugin.ts",
    ],
  );
});

test("barrels, declarations, generated files, tests and support folders are skipped; a bare kind is not a name", () => {
  assert.deepEqual(
    kind([
      "apps/academorix/console/src/functions/index.ts",
      "apps/academorix/console/src/types/env.d.ts",
      "apps/academorix/console/src/functions/format.generated.ts",
      "apps/academorix/console/src/functions/format.function.test.ts",
      "apps/academorix/console/src/functions/__tests__/helpers.ts",
      "apps/academorix/console/src/components/card/card.tsx",
      "apps/academorix/console/src/styles/app.css",
      "apps/academorix/console/src/functions/data.json",
    ]),
    [],
  );
  assert.equal(kind(["apps/academorix/console/src/functions/.function.ts"]).length, 1);
});

test("the nearest kind folder decides, and only folders inside the unit count", () => {
  assert.deepEqual(
    kind([
      "apps/academorix/console/package.json",
      "apps/academorix/console/src/components/functions/helper.function.ts",
      "apps/academorix/console/src/functions/types/shape.ts",
    ]),
    [
      "apps/academorix/console/src/functions/types/shape.ts: a file in types/ is named <name>.type.ts",
    ],
  );
});

test("the route tree of an app keeps its names: a route folder named like a kind is a URL segment", () => {
  assert.deepEqual(
    kind([
      "apps/academorix/mobile/package.json",
      "apps/academorix/mobile/src/app/events/[id].tsx",
      "apps/academorix/mobile/src/app/events/index.tsx",
      "apps/academorix/mobile/src/components/events/card.tsx",
    ]),
    [
      "apps/academorix/mobile/src/components/events/card.tsx: a file in events/ is named <name>.event.tsx",
    ],
  );
});
