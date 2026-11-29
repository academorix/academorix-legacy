// node --test packages/academorix/cli/__tests__/structure/repo-layout-check.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  E2E_UNITS,
  KINDS,
  RULES,
  analyse,
  findUnits,
  limitTo,
  parseArgs,
  summary,
} from "../../src/scripts/structure/repo-layout-check.script.mjs";

const script = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/scripts/structure/repo-layout-check.script.mjs",
);
const temps = [];
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

/** A small git checkout with these files tracked (contents do not matter to the check). */
function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), "layout-check-"));
  temps.push(root);
  for (const f of files) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), "x\n");
  }
  const git = (...args) => {
    const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  git("init", "-q");
  git("add", "-A");
  return root;
}

function run(root, ...args) {
  return spawnSync(process.execPath, [script, "--root", root, ...args], { encoding: "utf8" });
}

const of = (findings, rule) => findings.filter((f) => f.rule === rule).map((f) => f.path);

/** The files of a unit that complies with section 2. */
const unit = (dir, { license = false, tests = false } = {}) => [
  `${dir}/package.json`,
  `${dir}/turbo.jsonc`,
  `${dir}/tsconfig.json`,
  `${dir}/README.md`,
  `${dir}/AGENTS.md`,
  `${dir}/CHANGELOG.md`,
  ...(license ? [`${dir}/LICENSE`] : []),
  ...(tests ? [`${dir}/vitest.config.ts`, `${dir}/src/__tests__/a.function.test.ts`] : []),
];

test("rule ids are unique and every kind maps to a folder or a sibling", () => {
  const ids = RULES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("services-lib"));
  for (const [kind, rule] of Object.entries(KINDS))
    assert.ok(Boolean(rule.folder) !== Boolean(rule.beside), kind);
});

test("a compliant repo has no findings", () => {
  const files = [
    "README.md",
    "package.json",
    ".gitleaksignore",
    ...unit("apps/console", { tests: true }),
    "apps/console/src/actions/save.action.ts",
    "apps/console/src/components/card/card.tsx",
    "apps/console/src/components/card/card.props.ts",
    "apps/console/vite.config.ts",
    ...unit("packages/figentra/settings", { license: true }),
    ...unit("services"),
    "services/academy/attendance/encore.service.ts",
    "services/academy/attendance/README.md",
    "services/academy/attendance/AGENTS.md",
    "services/academy/attendance/CHANGELOG.md",
    "services/academy/attendance/src/modules/marks/queries/list.query.ts",
    "services/academy/attendance/src/config/marks.config.ts",
  ];
  assert.deepEqual(analyse(files), []);
});

test("banned folders: one finding per folder in apps / packages / workers; services under its own rule", () => {
  const f = analyse([
    "apps/landing/lib/a.ts",
    "apps/landing/lib/b.ts",
    "apps/landing/lib/deep/utils/c.ts",
    "packages/figentra/db/src/helpers/x.ts",
    "workers/edge/src/lib/y.ts",
    "services/lib/z.ts",
    "services/platform/iam/utils/w.ts",
    "tools/scripts/lib/not-checked.mjs",
  ]);
  assert.deepEqual(of(f, "banned-folder"), [
    "apps/landing/lib",
    "apps/landing/lib/deep/utils",
    "packages/figentra/db/src/helpers",
    "workers/edge/src/lib",
  ]);
  assert.match(f.find((x) => x.path === "apps/landing/lib").message, /3 files/);
  assert.deepEqual(of(f, "services-lib"), ["services/lib", "services/platform/iam/utils"]);
});

test("root folders and loose root files outside the standard are reported, with the standard's hint", () => {
  const f = analyse([
    "README.md",
    "turbo.jsonc",
    ".oxlintrc.jsonc",
    ".gitleaks.toml",
    "REMAINING-TASKS.md",
    "tsconfig.base.json",
    "ci/scripts/a.mjs",
    "tests/e2e/x.spec.ts",
    "docs/adr/0001.md",
  ]);
  assert.deepEqual(of(f, "root-folder"), ["ci", "tests"]);
  assert.deepEqual(of(f, "root-file").sort(), ["REMAINING-TASKS.md", "tsconfig.base.json"]);
  assert.match(f.find((x) => x.path === "REMAINING-TASKS.md").message, /docs\/history/);
  assert.match(f.find((x) => x.path === "ci").message, /tools\/ci/);
});

test("kind / folder: only <name>.<kind> files are read; tool configs at a unit's top are skipped", () => {
  const f = analyse([
    "apps/console/package.json",
    "apps/console/vite.config.ts",
    "apps/console/src/save.action.ts",
    "apps/console/src/actions/ok.action.ts",
    "apps/console/src/actions/nested/ok.action.ts",
    "apps/console/src/screens/home/list.query.tsx",
    "apps/console/src/env.d.ts",
    "apps/console/src/plain.ts",
    "apps/console/src/main.plugin.ts",
    "apps/console/src/settings/app.config.ts",
    "apps/console/src/components/card/card.props.ts",
    "apps/console/src/components/card/save.action.test.ts",
    "services/academy/attendance/encore.service.ts",
    "services/academy/attendance/marks.event.ts",
  ]);
  assert.deepEqual(of(f, "kind-folder").sort(), [
    "apps/console/src/components/card/card.props.ts",
    "apps/console/src/main.plugin.ts",
    "apps/console/src/save.action.ts",
    "apps/console/src/screens/home/list.query.tsx",
    "apps/console/src/settings/app.config.ts",
    "services/academy/attendance/marks.event.ts",
  ]);
  assert.match(f.find((x) => x.path.endsWith("main.plugin.ts")).message, /build\//);
});

test("units: apps, workers, nested packages, services; a deeper package.json in an app is not a unit", () => {
  const units = findUnits([
    "apps/console/package.json",
    "apps/console/src-tauri/e2e/package.json",
    "workers/edge/package.json",
    "workers/video-analysis/main.py",
    "packages/academorix/domain/package.json",
    "packages/academorix/domain/core/package.json",
    "services/package.json",
    "services/academy/attendance/encore.service.ts",
    "services/lib/encore.service.ts",
    "tests/e2e/package.json",
  ]);
  assert.deepEqual(units, [
    { path: "apps/console", kind: "app" },
    { path: "packages/academorix/domain", kind: "package" },
    { path: "packages/academorix/domain/core", kind: "package" },
    { path: "services", kind: "services" },
    { path: "services/academy/attendance", kind: "service" },
    { path: "workers/edge", kind: "worker" },
  ]);
});

test("unit files: missing ones, turbo.json to rename, LICENSE only in packages, vitest when tested", () => {
  const f = analyse([
    "apps/pitch/package.json",
    "apps/pitch/README.md",
    "apps/pitch/turbo.json",
    "apps/pitch/LICENSE",
    "apps/pitch/vite.config.ts",
    "apps/pitch/src/__tests__/a.test.ts",
    ...unit("packages/figentra/pdf"),
    "packages/figentra/pdf/src/__tests__/b.test.ts",
    "services/package.json",
    "services/academy/attendance/encore.service.ts",
    "services/academy/attendance/README.md",
    "services/academy/attendance/LICENSE",
    "services/academy/attendance/src/__tests__/c.test.ts",
  ]);
  const byPath = Object.fromEntries(
    f.filter((x) => x.rule === "unit-file").map((x) => [x.path, x.message]),
  );
  assert.deepEqual(Object.keys(byPath).sort(), [
    "apps/pitch/AGENTS.md",
    "apps/pitch/CHANGELOG.md",
    "apps/pitch/LICENSE",
    "apps/pitch/tsconfig.json",
    "apps/pitch/turbo.json",
    "apps/pitch/vitest.config.ts",
    "packages/figentra/pdf/LICENSE",
    "packages/figentra/pdf/vitest.config.ts",
    "services/AGENTS.md",
    "services/CHANGELOG.md",
    "services/README.md",
    "services/academy/attendance/AGENTS.md",
    "services/academy/attendance/CHANGELOG.md",
    "services/academy/attendance/LICENSE",
    "services/tsconfig.json",
    "services/turbo.jsonc",
    "services/vitest.config.ts",
  ]);
  assert.equal(byPath["apps/pitch/turbo.json"], "rename to turbo.jsonc");
  assert.match(byPath["apps/pitch/vitest.config.ts"], /vite\.config\.ts/);
  assert.match(byPath["apps/pitch/LICENSE"], /packages only; this is an app/);
  assert.match(byPath["services/academy/attendance/LICENSE"], /this is a service/);
  // a service is never asked for its own package.json, turbo or tsconfig
  assert.ok(!Object.keys(byPath).some((p) => /attendance\/(package|turbo|tsconfig)/.test(p)));
});

test("vitest.config.ts is asked for only from a unit whose scripts call Vitest (when the package.json can be read)", () => {
  const manifests = {
    "apps/edge/package.json": '{ "scripts": { "test": "node --test src/__tests__/*.test.ts" } }',
    "apps/mobile/package.json": '{ "scripts": { "test": "vitest run" } }',
    "apps/ops/package.json":
      '{ "devDependencies": { "vitest": "catalog:" }, "scripts": { "test": "node --test" } }',
    "apps/odd/package.json": "not json",
  };
  const files = [];
  for (const a of ["edge", "mobile", "ops", "odd"])
    files.push(...unit(`apps/${a}`), `apps/${a}/src/__tests__/a.function.test.ts`);
  const readText = (path) => manifests[path] ?? null;
  const asked = (findings) =>
    findings.filter((x) => x.path.endsWith("vitest.config.ts")).map((x) => x.path);
  // node:test, jiti and Playwright units need no Vitest config; a Vitest unit and an unreadable manifest do
  assert.deepEqual(asked(analyse(files, { readText })), [
    "apps/mobile/vitest.config.ts",
    "apps/odd/vitest.config.ts",
  ]);
  // without a reader every unit with tests is asked (the path-only mode)
  assert.equal(asked(analyse(files)).length, 4);
  // a Vitest unit that has the file is clean
  assert.deepEqual(asked(analyse([...files, "apps/mobile/vitest.config.ts"], { readText })), [
    "apps/odd/vitest.config.ts",
  ]);
});

test("tsconfig.json is asked for only from a unit with TypeScript of its own", () => {
  const base = (dir) => [
    `${dir}/package.json`,
    `${dir}/turbo.jsonc`,
    `${dir}/README.md`,
    `${dir}/AGENTS.md`,
    `${dir}/CHANGELOG.md`,
  ];
  const f = analyse([
    ...base("apps/wordpress-plugin"),
    "apps/wordpress-plugin/academorix-widgets/a.php",
    "apps/wordpress-plugin/tools/po2mo.mjs",
    // its TypeScript belongs to the nested package, which has a package.json and a tsconfig of its own
    ...base("apps/shopify-app"),
    "apps/shopify-app/academorix-app/package.json",
    "apps/shopify-app/academorix-app/tsconfig.json",
    "apps/shopify-app/academorix-app/src/index.ts",
    ...base("apps/edge"),
    "apps/edge/src/index.ts",
    "apps/edge/src/env.d.ts",
    ...base("apps/declared"),
    "apps/declared/src/env.d.ts",
  ]);
  assert.deepEqual(of(f, "unit-file"), ["apps/edge/tsconfig.json"]);
});

test("the e2e unit's specs sit in their journey's folder; every other unit's tests need __tests__/", () => {
  assert.deepEqual([...E2E_UNITS], ["apps/e2e"]);
  const f = analyse([
    "apps/e2e/package.json",
    "apps/e2e/api/isolation.spec.ts",
    "apps/e2e/console/deep/home.spec.ts",
    "apps/e2e/support/dev-session-guard.unit.mjs",
    "apps/console/package.json",
    "apps/console/e2e/home.spec.ts",
    "apps/e2e-tools/package.json",
    "apps/e2e-tools/a.spec.ts",
  ]);
  assert.deepEqual(of(f, "test-location"), [
    "apps/console/e2e/home.spec.ts",
    "apps/e2e-tools/a.spec.ts",
  ]);
});

test("tests outside __tests__/ are reported; fixtures and other roots are skipped", () => {
  const f = analyse([
    "apps/console/src/a.test.ts",
    "apps/console/src/__tests__/b.test.ts",
    "apps/console/src/x/__tests__/deep/c.spec.tsx",
    "packages/figentra/db/src/fixtures/d.test.ts",
    "services/lib/e.test.mjs",
    "workers/edge/f.spec.js",
    "tests/e2e/g.spec.ts",
    "tools/scripts/h.test.mjs",
    "apps/console/src/i.test.snap",
  ]);
  assert.deepEqual(of(f, "test-location"), [
    "apps/console/src/a.test.ts",
    "services/lib/e.test.mjs",
    "workers/edge/f.spec.js",
  ]);
});

test("--unit limits the findings to one path, and the summary counts every rule", () => {
  const findings = [
    { rule: "test-location", path: "apps/console/a.test.ts", message: "m" },
    { rule: "test-location", path: "apps/console-x/b.test.ts", message: "m" },
    { rule: "root-file", path: "loose.txt", message: "m" },
  ];
  assert.deepEqual(
    limitTo(findings, "apps/console/").map((f) => f.path),
    ["apps/console/a.test.ts"],
  );
  const text = summary(findings);
  for (const r of RULES) assert.ok(text.includes(r.label), r.label);
  assert.match(text, /total\s+3/);
});

test("arguments: known flags only, --unit and --root need a value", () => {
  assert.deepEqual(parseArgs(["--json", "--unit", "apps/landing", "--strict"]), {
    json: true,
    strict: true,
    unit: "apps/landing",
    root: null,
  });
  assert.throws(() => parseArgs(["--fix"]), /unknown argument/);
  assert.throws(() => parseArgs(["--unit"]), /needs a path/);
  assert.throws(() => parseArgs(["--unit", "--json"]), /needs a path/);
});

test("the command reads git ls-files, prints JSON, and exits 0 unless --strict", () => {
  const root = fixture([
    "README.md",
    "apps/landing/lib/a.ts",
    "apps/landing/package.json",
    "untracked-later.md",
  ]);
  const json = run(root, "--json");
  assert.equal(json.status, 0, json.stderr);
  const findings = JSON.parse(json.stdout);
  assert.ok(findings.every((f) => Object.keys(f).join() === "rule,path,message"));
  assert.ok(findings.some((f) => f.rule === "banned-folder" && f.path === "apps/landing/lib"));
  assert.ok(findings.some((f) => f.rule === "root-file" && f.path === "untracked-later.md"));

  const text = run(root);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /report only/);

  assert.equal(run(root, "--strict").status, 1);
  const clean = run(root, "--strict", "--unit", "docs");
  assert.equal(clean.status, 0);
  assert.equal(run(root, "--nope").status, 2);
});

test("an untracked file is not read", () => {
  const root = fixture(["README.md"]);
  writeFileSync(join(root, "stray.txt"), "x\n");
  const r = run(root, "--json", "--strict");
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(JSON.parse(r.stdout), []);
});
