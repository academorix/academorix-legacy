// node --test packages/academorix/cli/__tests__/structure/layout-units.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findUnits,
  layoutFindings,
  placementFindings,
  productKeys,
  productOfUnits,
} from "../../src/core/structure/functions/layout-units.function.mjs";

const KEYS = ["academorix", "platform", "pay", "care", "sites", "vision"];
const place = (files, productOf) =>
  placementFindings({ units: findUnits(files), keys: KEYS, productOf }).map((f) => f.path);
const layout = (files) =>
  layoutFindings({ files, units: findUnits(files), keys: KEYS })
    .map((f) => f.path)
    .sort();

test("product keys come from the product map, with the built-in list as the fallback", () => {
  const map = JSON.stringify({
    products: ["alpha", "beta"],
    units: [
      { id: "apps/x", product: "alpha" },
      { id: "apps/y", product: null },
    ],
  });
  const read = (p) => (p === ".generated/product-map.json" ? map : undefined);
  assert.deepEqual(productKeys(read), ["alpha", "beta"]);
  assert.equal(productKeys(() => "not json").length, 17);
  assert.equal(productKeys(null).length, 17);
  assert.deepEqual([...productOfUnits(read)], [["apps/x", "alpha"]]);
});

test("placement: <layer>/<product>/<unit> with a known product key, one finding per unit", () => {
  assert.deepEqual(
    place([
      "apps/academorix/console/package.json",
      "apps/console/package.json",
      "apps/unknown/thing/package.json",
      "services/care/safety/encore.service.ts",
      "services/academy/people/encore.service.ts",
      "workers/vision/video-analysis/package.json",
      "workers/video-analysis/package.json",
      "packages/academorix/domain/package.json",
    ]),
    ["apps/console", "apps/unknown/thing", "services/academy/people", "workers/video-analysis"],
  );
});

test("placement: shared package scopes are accepted, apps and services never take them, apps/e2e stays top-level", () => {
  assert.deepEqual(
    place([
      "packages/figentra/db/package.json",
      "packages/integrations/shopify/package.json",
      "packages/plugins/shopify/package.json",
      "apps/figentra/console/package.json",
      "apps/e2e/package.json",
      "services/package.json",
    ]),
    ["packages/plugins/shopify", "apps/figentra/console"].sort(),
  );
});

test("placement: a package is not at packages/<name>, and one nested in another package is part of its home", () => {
  assert.deepEqual(
    place([
      "packages/loose/package.json",
      "packages/academorix/domain/package.json",
      "packages/academorix/domain/core/package.json",
    ]),
    ["packages/loose"],
  );
});

test("placement: the message names the product the product map gives the unit", () => {
  const f = placementFindings({
    units: findUnits(["apps/console/package.json", "apps/oversight-mobile/package.json"]),
    keys: KEYS,
    productOf: new Map([["apps/console", "academorix"]]),
  });
  assert.match(f[0].message, /product map says academorix: apps\/academorix\/console/);
  assert.doesNotMatch(f[1].message, /product map/);
});

const app = (dir, ...more) => [
  `${dir}/package.json`,
  `${dir}/README.md`,
  ...more.map((m) => `${dir}/${m}`),
];

test("layout: an app root keeps only tool config, package docs, public/, __tests__/ and scripts/ (owner rule b)", () => {
  assert.deepEqual(
    layout(
      app(
        "apps/academorix/console",
        "AGENTS.md",
        "CHANGELOG.md",
        "translations.md",
        "turbo.jsonc",
        "tsconfig.json",
        "tsconfig.node.json",
        "vite.config.ts",
        "vitest.config.ts",
        "next.config.mjs",
        "open-next.config.ts",
        "postcss.config.mjs",
        "wrangler.jsonc",
        "runway.yaml",
        "index.html",
        "next-env.d.ts",
        ".gitignore",
        "public/favicon.ico",
        "__tests__/a.test.ts",
        "scripts/build.mjs",
        "src/main.tsx",
        "src-tauri/Cargo.toml",
        ".eas/workflows/build.yml",
      ),
    ),
    [],
  );
  assert.deepEqual(
    layout(
      app(
        "apps/academorix/console",
        "app/page.tsx",
        "content/a.mdx",
        "assets/logo.svg",
        "fonts.d.ts",
        "custom-worker.mjs",
        "worker/index.ts",
        "lib/a.ts",
      ),
    ),
    [
      "apps/academorix/console/app",
      "apps/academorix/console/assets",
      "apps/academorix/console/content",
      "apps/academorix/console/custom-worker.mjs",
      "apps/academorix/console/fonts.d.ts",
      "apps/academorix/console/lib",
      "apps/academorix/console/worker",
    ],
  );
});

test("layout: a framework-required folder is allowed in the one app that needs it", () => {
  assert.deepEqual(layout(app("apps/academorix/cms", "migrations/a/index.ts")), []);
  assert.deepEqual(layout(app("apps/academorix/console", "migrations/a/index.ts")), [
    "apps/academorix/console/migrations",
  ]);
});

test("layout: the src/ of an app holds its eight kind folders, framework entries and its entry files", () => {
  const dirs = [
    "boot",
    "build",
    "components",
    "constants",
    "functions",
    "stores",
    "types",
    "styles",
    "app",
    "content",
  ];
  assert.deepEqual(
    layout([
      ...app("apps/academorix/landing"),
      ...dirs.map((d) => `apps/academorix/landing/src/${d}/a.ts`),
      "apps/academorix/landing/src/main.tsx",
      "apps/academorix/landing/src/env.d.ts",
      "apps/academorix/landing/src/middleware.ts",
    ]),
    [],
  );
  assert.deepEqual(
    layout([
      ...app("apps/academorix/landing"),
      "apps/academorix/landing/src/lib/a.ts",
      "apps/academorix/landing/src/styles.css",
      "apps/academorix/landing/src/helpers.ts",
    ]),
    [
      "apps/academorix/landing/src/helpers.ts",
      "apps/academorix/landing/src/lib",
      "apps/academorix/landing/src/styles.css",
    ],
  );
});

test("layout: a package holds src/{config,contracts,core,testing} and assets; a worker src/{main,constants,functions,interfaces,types}", () => {
  const pkg = (dir) => [`${dir}/package.json`, `${dir}/LICENSE`, `${dir}/README.md`];
  assert.deepEqual(
    layout([
      ...pkg("packages/figentra/db"),
      "packages/figentra/db/src/index.ts",
      "packages/figentra/db/src/config/a.config.ts",
      "packages/figentra/db/src/contracts/a.ts",
      "packages/figentra/db/src/core/a.ts",
      "packages/figentra/db/src/testing/a.ts",
      "packages/figentra/db/assets/lang/en.json",
      "packages/figentra/db/bin/tool.mjs",
      ...pkg("workers/platform/edge"),
      "workers/platform/edge/src/main.ts",
      "workers/platform/edge/src/constants/a.ts",
      "workers/platform/edge/src/functions/a.ts",
      "workers/platform/edge/src/interfaces/a.ts",
      "workers/platform/edge/src/types/a.ts",
      "workers/platform/edge/wrangler.jsonc",
    ]),
    [],
  );
  assert.deepEqual(
    layout([
      ...pkg("packages/figentra/db"),
      "packages/figentra/db/src/react/a.ts",
      "packages/figentra/db/src/rls.ts",
      "packages/figentra/db/css/a.css",
      ...pkg("workers/platform/edge"),
      "workers/platform/edge/src/index.ts",
      "workers/platform/edge/src/detach.ts",
      "workers/platform/edge/src/core/a.ts",
    ]),
    [
      "packages/figentra/db/css",
      "packages/figentra/db/src/react",
      "packages/figentra/db/src/rls.ts",
      "workers/platform/edge/src/core",
      "workers/platform/edge/src/detach.ts",
      "workers/platform/edge/src/index.ts",
    ],
  );
});

test("layout: a service keeps encore.service.ts, docs, assets/ and src/{infra,database,modules}", () => {
  const svc = "services/academorix/attendance";
  assert.deepEqual(
    layout([
      "services/package.json",
      `${svc}/encore.service.ts`,
      `${svc}/README.md`,
      `${svc}/AGENTS.md`,
      `${svc}/CHANGELOG.md`,
      `${svc}/SECURITY.md`,
      `${svc}/assets/lang/en/attendance.json`,
      `${svc}/src/infra/database.ts`,
      `${svc}/src/database/database.ts`,
      `${svc}/src/modules/attendance/actions/a.action.ts`,
      `${svc}/src/__tests__/a.test.ts`,
      `${svc}/src/service.declaration.ts`,
    ]),
    [],
  );
  assert.deepEqual(
    layout([
      "services/package.json",
      `${svc}/encore.service.ts`,
      `${svc}/api.ts`,
      `${svc}/__tests__/a.test.ts`,
      `${svc}/src/helpers/a.ts`,
      `${svc}/src/cache.ts`,
    ]),
    [`${svc}/__tests__`, `${svc}/api.ts`, `${svc}/src/cache.ts`, `${svc}/src/helpers`],
  );
});

test("layout: the services unit holds product folders, scripts and tests; its own loose files are findings", () => {
  assert.deepEqual(
    layout([
      "services/package.json",
      "services/encore.app",
      "services/tsconfig.json",
      "services/turbo.jsonc",
      "services/vite.config.ts",
      "services/README.md",
      "services/runway.yaml",
      "services/endpoints.json",
      "services/scripts/a.mjs",
      "services/academorix/attendance/encore.service.ts",
      "services/academy/people/encore.service.ts",
    ]),
    [],
  );
  assert.deepEqual(layout(["services/package.json", "services/notes.txt", "services/stray/a.ts"]), [
    "services/notes.txt",
    "services/stray",
  ]);
});

test("layout: a Python unit is not read, and a package.json deeper in an app is part of the app", () => {
  assert.deepEqual(
    layout([
      "workers/vision/video-analysis/pyproject.toml",
      "workers/vision/video-analysis/worker/main.py",
      "workers/vision/video-analysis/tests/test_a.py",
    ]),
    [],
  );
  assert.deepEqual(
    layout([
      ...app("apps/shopify-app"),
      "apps/shopify-app/academorix-app/package.json",
      "apps/shopify-app/academorix-app/src/a.ts",
    ]),
    ["apps/shopify-app/academorix-app"],
  );
});

test("layout: the docs app keeps the internal documents in src/internal (owner placement, as a rule); no other unit does", () => {
  assert.deepEqual(
    layout(
      app(
        "apps/academorix/docs",
        "src/internal/adr/0001-a.md",
        "src/internal/standards/ui.md",
        "src/app/page.tsx",
      ),
    ),
    [],
  );
  assert.deepEqual(layout(app("apps/academorix/console", "src/internal/a.md")), [
    "apps/academorix/console/src/internal",
  ]);
});

test("layout: shopify.app.toml stays at the Shopify app's root (the Shopify CLI reads it there)", () => {
  const pkg = "packages/integrations/shopify/academorix-app";
  assert.deepEqual(
    layout([
      `${pkg}/package.json`,
      `${pkg}/README.md`,
      `${pkg}/shopify.app.toml`,
      `${pkg}/src/index.ts`,
    ]),
    [],
  );
  assert.deepEqual(layout([`${pkg}/package.json`, `${pkg}/README.md`, `${pkg}/shopify.web.toml`]), [
    `${pkg}/shopify.web.toml`,
  ]);
});

test("units: a package.json below a package's src/ pins a tool install of that package, never a unit (the box eas-cli)", () => {
  const cli = "packages/academorix/cli";
  const files = [
    `${cli}/package.json`,
    `${cli}/README.md`,
    `${cli}/src/core/scripts/box/eas-cli/package.json`,
    `${cli}/src/core/scripts/box/eas-cli/package-lock.json`,
    "packages/integrations/shopify/package.json",
    "packages/integrations/shopify/academorix-app/package.json",
  ];
  assert.deepEqual(
    findUnits(files).map((u) => u.path),
    [cli, "packages/integrations/shopify", "packages/integrations/shopify/academorix-app"],
  );
  assert.deepEqual(layout(files), []);
});

test("layout: a folder is one finding with its file count", () => {
  const f = layoutFindings({
    files: [
      ...app("apps/academorix/console"),
      "apps/academorix/console/lib/a.ts",
      "apps/academorix/console/lib/b.ts",
    ],
    units: findUnits([...app("apps/academorix/console"), "apps/academorix/console/lib/a.ts"]),
    keys: KEYS,
  });
  assert.equal(f.length, 1);
  assert.match(f[0].message, /lib\/ at the root of an app \(2 files\).*move it under src\//);
});
