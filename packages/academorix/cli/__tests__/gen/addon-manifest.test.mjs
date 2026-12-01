// node --test packages/academorix/cli/__tests__/gen/addon-manifest.test.mjs  (pnpm academorix test gen)
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  coreImports,
  encoreClientNames,
  importSpecifiers,
  manifestFindings,
  run,
} from "../../src/core/check/functions/addon-manifest.function.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

const manifest = (over = {}) => ({
  id: "wearables",
  kind: "add_on",
  entitlementKey: "wearables",
  minimumPlan: "starter",
  meters: [],
  services: [{ name: "wearables", shared: false }],
  ...over,
});
const CATALOGUE = { wearables: { minimumPlan: "starter" }, payroll: { minimumPlan: "starter" } };
const DIRS = { wearables: "services/academorix/coaching/wearables", finance: "services/academorix/money/finance" };
const rules = (list) => list.map((f) => f.rule).sort();

test("a clean manifest has no findings", () => {
  assert.deepEqual(
    manifestFindings({
      manifests: [manifest()],
      dirs: DIRS,
      catalogue: CATALOGUE,
      apps: { wearables: "wearables" },
    }),
    [],
  );
});

test("a manifest naming a missing service is reported", () => {
  const out = manifestFindings({
    manifests: [manifest({ services: [{ name: "ghost", shared: false }] })],
    dirs: DIRS,
    catalogue: CATALOGUE,
  });
  assert.deepEqual(rules(out), ["missing-service"]);
  assert.match(out[0].message, /ghost/);
});

test("an id missing from ADD_ONS is reported, and e-signatures-style null plans differ", () => {
  const unknown = manifestFindings({
    manifests: [manifest({ id: "mystery" })],
    dirs: DIRS,
    catalogue: CATALOGUE,
    apps: { wearables: "mystery" },
  });
  assert.deepEqual(rules(unknown), ["unknown-add-on"]);
  const nullPlan = manifestFindings({
    manifests: [manifest()],
    dirs: DIRS,
    catalogue: { wearables: { minimumPlan: null } },
    apps: { wearables: "wearables" },
  });
  assert.deepEqual(rules(nullPlan), ["plan-differs"]);
});

test("minimumPlan differing from the price catalogue is reported", () => {
  const out = manifestFindings({
    manifests: [manifest({ minimumPlan: "pro" })],
    dirs: DIRS,
    catalogue: CATALOGUE,
    apps: { wearables: "wearables" },
  });
  assert.deepEqual(rules(out), ["plan-differs"]);
  assert.match(out[0].message, /pro/);
  assert.equal(out[0].blocking, false);
});

test("service-apps.json: a whole-service add-on must be mapped, a shared service must not", () => {
  const unmapped = manifestFindings({ manifests: [manifest()], dirs: DIRS, catalogue: CATALOGUE });
  assert.deepEqual(rules(unmapped), ["app-not-mapped"]);
  const shared = manifestFindings({
    manifests: [manifest({ id: "payroll", services: [{ name: "finance", shared: true }] })],
    dirs: DIRS,
    catalogue: CATALOGUE,
    apps: { finance: "payroll" },
  });
  assert.deepEqual(rules(shared), ["shared-service-mapped"]);
});

test("importSpecifiers and encoreClientNames read the forms services use", () => {
  const text = [
    'import { a } from "../wearables/events";',
    'export * from "./x";',
    'const m = await import("../../y");',
    'import { player_development as development, wearables as w, tenancy } from "~encore/clients";',
  ].join("\n");
  assert.deepEqual(
    importSpecifiers(text).map((s) => [s.spec, s.line]),
    [
      ["../wearables/events", 1],
      ["./x", 2],
      ["../../y", 3],
      ["~encore/clients", 4],
    ],
  );
  assert.deepEqual(encoreClientNames(text), [
    { name: "development", line: 4 },
    { name: "wearables", line: 4 },
    { name: "tenancy", line: 4 },
  ]);
});

const WHOLE = [{ id: "wearables", name: "wearables", dir: "services/academorix/coaching/wearables" }];

test("a core service or package importing a whole-service add-on is reported", () => {
  const hits = coreImports({
    addOns: WHOLE,
    files: [
      {
        path: "services/academorix/coaching/player-development/a.ts",
        text: 'import { t } from "../wearables/events";',
      },
      {
        path: "services/academorix/money/finance/b.ts",
        text: 'import { t } from "../../academorix/wearables/events";',
      },
      {
        path: "services/platform/identity/tenancy/c.ts",
        text: 'import { wearables } from "~encore/clients";',
      },
      {
        path: "packages/academorix/x/src/d.ts",
        text: 'import { t } from "../../../../services/academorix/wearables/events";',
      },
    ],
  });
  assert.deepEqual(
    hits.map((h) => h.path),
    [
      "services/academorix/coaching/player-development/a.ts",
      "services/academorix/money/finance/b.ts",
      "services/platform/identity/tenancy/c.ts",
      "packages/academorix/x/src/d.ts",
    ],
  );
  assert.equal(hits[0].line, 1);
});

test("files inside the add-on, and unrelated imports, are not reported", () => {
  const hits = coreImports({
    addOns: WHOLE,
    files: [
      {
        path: "services/academorix/coaching/wearables/a.ts",
        text: 'import { t } from "./events";\nimport { wearables } from "~encore/clients";',
      },
      { path: "services/academorix/coaching/wearables/sub/b.ts", text: 'import { t } from "../events";' },
      {
        path: "services/academorix/coaching/player-development/c.ts",
        text: 'import { t } from "../wearables-other/x";\nimport { people } from "~encore/clients";',
      },
      {
        path: "services/academorix/coaching/player-development/d.md",
        text: 'import { t } from "../wearables/events";',
      },
    ],
  });
  assert.deepEqual(hits, []);
});

test("a shared service is never treated as add-on code", () => {
  const out = manifestFindings({
    manifests: [manifest({ id: "payroll", services: [{ name: "finance", shared: true }] })],
    dirs: DIRS,
    catalogue: CATALOGUE,
    files: [
      { path: "services/platform/x/a.ts", text: 'import { t } from "../../pay/finance/api";' },
    ],
  });
  assert.deepEqual(out, []);
});

test("run() reads the repository and never returns a blocking finding", async () => {
  const out = await run({ root });
  for (const f of out) {
    assert.equal(f.check, "addon-manifest");
    assert.equal(f.blocking, false);
  }
  assert.deepEqual(
    out.filter((f) => f.rule !== "core-imports-add-on"),
    [],
  );
});
