#!/usr/bin/env node
/* Tests for check-shared-logic.mjs using node:test, temp dirs and a temp baseline. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-shared-logic.script.mjs");
const repo = resolve(here, "../../../../..");

function setup(files, baseline) {
  const dir = mkdtempSync(join(tmpdir(), "shared-logic-"));
  const src = join(dir, "src");
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(src, name)), { recursive: true });
    writeFileSync(join(src, name), body);
  }
  const baselinePath = join(dir, "baseline.json");
  const key = (name) => relative(repo, join(src, name));
  if (baseline) {
    const mapped = Object.fromEntries(
      Object.entries(baseline).map(([rule, sites]) => [
        rule,
        Object.fromEntries(Object.entries(sites).map(([n, c]) => [key(n), c])),
      ]),
    );
    writeFileSync(baselinePath, JSON.stringify(mapped));
  }
  return { src, baselinePath, key };
}

function run({ src, baselinePath }, ...extra) {
  const r = spawnSync(process.execPath, [script, src, ...extra], {
    encoding: "utf8",
    env: { ...process.env, SHARED_LOGIC_BASELINE: baselinePath },
  });
  return { code: r.status, out: r.stderr + r.stdout };
}

test("passes when nothing is hand-formatted", () => {
  assert.equal(run(setup({ "a.tsx": "format.money(m);\nconst half = x / 10;\n" })).code, 0);
});

test("fails on a new Intl.* or toLocale*String call", () => {
  const r = run(
    setup({
      "a.tsx":
        'new Intl.NumberFormat("en").format(1);\nd.toLocaleDateString();\nn.toLocaleString("en");\nx.toLocaleUpperCase();\n',
    }),
  );
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /a\.tsx: 3 intl site/);
});

test("fails on / 100 beside minor units, not on percentages or basis points", () => {
  const bad = run(
    setup({ "a.ts": "const major = amountMinor / 100;\nconst m = (minor / 100).toFixed(2);\n" }),
  );
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /2 money-div-100 site/);
  const ok = run(
    setup({
      "b.ts":
        "const pct = payFeeBps / 100;\nconst share = used / 100;\nconst big = minor / 1000;\nconst r = Math.floor(exact / 100) * 100;\n",
    }),
  );
  assert.equal(ok.code, 0, ok.out);
});

test("ignores comments, tests and generated code", () => {
  const r = run(
    setup({
      "a.ts":
        "// new Intl.NumberFormat() and minor / 100\n/* d.toLocaleString() */\nconst x = 1;\n",
      "a.test.ts": "new Intl.NumberFormat();\n",
      "generated/x.ts": "new Intl.NumberFormat();\n",
      "test/y.ts": "new Intl.NumberFormat();\n",
    }),
  );
  assert.equal(r.code, 0, r.out);
});

test("baselined sites pass; growth fails; a shrunk file asks for a lower baseline", () => {
  const files = { "a.tsx": "new Intl.NumberFormat();\n" };
  assert.equal(run(setup(files, { intl: { "a.tsx": 1 } })).code, 0);
  const grown = run(
    setup(
      { "a.tsx": "new Intl.NumberFormat();\nnew Intl.DateTimeFormat();\n" },
      { intl: { "a.tsx": 1 } },
    ),
  );
  assert.equal(grown.code, 1, grown.out);
  const shrunk = setup({ "a.tsx": "format();\n" }, { intl: { "a.tsx": 2 } });
  const r = run(shrunk);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /lower the baseline/);
  assert.equal(run(shrunk, "--write").code, 0);
  assert.deepEqual(JSON.parse(readFileSync(shrunk.baselinePath, "utf8")), {
    intl: {},
    "money-div-100": {},
  });
});

test("the repository's own baseline matches the tree", () => {
  const r = spawnSync(process.execPath, [script, join(repo, "apps"), join(repo, "packages")], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

/** A temp repository root with the sites' folders, so the sites' formatter has its real repo path. */
function sitesRoot(files) {
  const root = mkdtempSync(join(tmpdir(), "shared-logic-sites-"));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), body);
  }
  const r = spawnSync(process.execPath, [script, join(root, "apps/sites/renderer")], {
    encoding: "utf8",
    env: {
      ...process.env,
      SHARED_LOGIC_ROOT: root,
      SHARED_LOGIC_BASELINE: join(root, "baseline.json"),
    },
  });
  return { code: r.status, out: r.stderr + r.stdout };
}

const DAY = 'export const d = new Intl.DateTimeFormat("en-GB", { day: "numeric" }).format(now);\n';

test("sites: Intl is allowed in apps/sites/renderer/src/functions/intl.function.ts and nowhere else in the sites", () => {
  assert.equal(sitesRoot({ "apps/sites/renderer/src/functions/intl.function.ts": DAY }).code, 0);
  const lib = sitesRoot({ "apps/sites/renderer/src/functions/offers.function.ts": DAY });
  assert.equal(lib.code, 1, lib.out);
  assert.match(lib.out, /apps\/sites\/sites\/src\/functions\/offers\.function\.ts: 1 intl site/);
  const component = sitesRoot({ "apps/sites/renderer/src/components/site/frame.tsx": DAY });
  assert.equal(component.code, 1, component.out);
  // Only the formatter's own file: an intl.ts in another folder is not it.
  assert.equal(sitesRoot({ "apps/sites/renderer/components/intl.ts": DAY }).code, 1);
});

test("the integrations under packages/ are not read: their scripts run inside Shopify and WordPress", () => {
  const root = mkdtempSync(join(tmpdir(), "shared-logic-integrations-"));
  const files = {
    "packages/shared/integrations/shopify/academorix-app/assets/assets/app.js": DAY,
    "packages/shared/integrations/wordpress/src/core/widgets/assets/admin.js": DAY,
    "packages/shared/venue-geometry/src/core/a.ts": DAY,
  };
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), body);
  }
  const r = spawnSync(process.execPath, [script, join(root, "packages")], {
    encoding: "utf8",
    env: {
      ...process.env,
      SHARED_LOGIC_ROOT: root,
      SHARED_LOGIC_BASELINE: join(root, "baseline.json"),
    },
  });
  const out = r.stderr + r.stdout;
  assert.equal(r.status, 1, out);
  assert.match(out, /packages\/venue\/venue\/src\/core\/a\.ts: 1 intl site/);
  assert.doesNotMatch(out, /integrations/);
});
