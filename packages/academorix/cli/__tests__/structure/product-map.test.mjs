// node --test packages/academorix/cli/__tests__/structure/product-map.test.mjs  (pnpm academorix test check)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  classify,
  clientCallsOf,
  foldProduct,
  importsOf,
  makeLocator,
  makePlacer,
  readPlacement,
} from "../../src/core/structure/functions/product-map.function.mjs";
import { mapIsCurrent, render } from "../../src/core/scripts/structure/product-map.script.mjs";
import {
  addPathEntries,
  applyMapping,
  buildMoveMapping,
  carveTarget,
  packagePathEntries,
  resolveIn,
  simulateRewrites,
  targetOf,
} from "../../src/core/scripts/structure/product-move.script.mjs";

test("importsOf finds static, type, dynamic and mocked imports with their line and names", () => {
  const text = [
    'import { a, type B, c as d } from "./x";',
    "// import { nope } from './commented';",
    'export * from "../y";',
    'const m = await import("./lazy");',
    'vi.mock("./mocked");',
  ].join("\n");
  const found = importsOf(text);
  assert.deepEqual(
    found.map((f) => [f.spec, f.line]),
    [
      ["./x", 1],
      ["../y", 3],
      ["./lazy", 4],
      ["./mocked", 5],
    ],
  );
  assert.deepEqual(found[0].names, ["a", "B", "c"]);
});

test("clientCallsOf reads service names, hyphenated clients and aliases", () => {
  const calls = clientCallsOf(
    'import { people, video_analysis, settings as svc } from "~encore/clients";',
  );
  assert.deepEqual(
    calls.map((c) => [c.service, c.alias]),
    [
      ["people", "people"],
      ["video-analysis", "video_analysis"],
      ["settings", "svc"],
    ],
  );
});

test("classify: same, to platform, from platform, crossing, unplaced", () => {
  assert.equal(classify("venue", "venue"), "same");
  assert.equal(classify("venue", "platform"), "to-kernel");
  assert.equal(classify("platform", "venue"), "from-kernel");
  assert.equal(classify("venue", "care"), "crossing");
  assert.equal(classify(null, "care"), "unplaced");
});

test("foldProduct keeps the accepted products and folds the rest into academorix", () => {
  const placement = { acceptedProducts: ["vision", "venue", "pay", "oversight", "platform"] };
  assert.equal(foldProduct(placement, "vision"), "vision");
  assert.equal(foldProduct(placement, "care"), "academorix");
  assert.equal(foldProduct(placement, "platform"), "platform");
});

test("file rules refine a unit; a target without an extension matches the same rule", () => {
  const placer = makePlacer({
    units: { "services/a/b": { product: "academorix", labels: [] } },
    fileRules: [{ unit: "services/a/b", match: "^stripe(\\.|-|$)", product: "pay" }],
  });
  assert.equal(placer.ofFile("services/a/b", "services/a/b/stripe.ts").product, "pay");
  assert.equal(placer.ofFile("services/a/b", "services/a/b/stripe").product, "pay");
  assert.equal(placer.ofFile("services/a/b", "services/a/b/api.ts").product, "academorix");
});

// CTO registry review (ACA-2838, 30 Nov): the console's chat route guard and its test sit in the platform
// rows of the real placement table, by name, not by a catch-all.
test("the real placement table puts the console's chat-routes guard and its test in the platform rows", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
  const placer = makePlacer(readPlacement(root));
  for (const file of [
    "apps/academorix/console/src/functions/chat-routes.function.ts",
    "apps/academorix/console/scripts/__tests__/chat-routes.test.mjs",
  ]) {
    assert.ok(existsSync(join(root, file)), `${file} exists`);
    const placed = placer.ofFile("apps/academorix/console", file);
    assert.equal(placed.product, "platform", file);
    assert.match(placed.rule ?? "", /\|chat-routes\|/, file);
  }
});

test("makeLocator picks the longest unit folder", () => {
  const locate = makeLocator([{ id: "services" }, { id: "services/lib" }, { id: "services/a/b" }]);
  assert.equal(locate("services/a/b/x.ts"), "services/a/b");
  assert.equal(locate("services/lib/y.ts"), "services/lib");
  assert.equal(locate("services/encore.app"), "services");
});

test("targetOf: the platform and core stay, a product service gets its folder, moveTo wins", () => {
  const svc = { id: "services/academy/facilities", kind: "service" };
  assert.equal(targetOf(svc, "venue", "core"), "services/venue/facilities");
  assert.equal(targetOf(svc, "academorix", "core"), null);
  assert.equal(targetOf(svc, "academorix", "all"), "services/academorix/facilities");
  assert.equal(targetOf(svc, "platform", "all"), null);
  assert.equal(targetOf({ id: "apps/console", kind: "app" }, "care", "all"), null);
  assert.equal(
    targetOf(
      { id: "packages/academorix/oversight-api", kind: "package" },
      "oversight",
      "core",
      "packages/oversight/api",
    ),
    "packages/oversight/api",
  );
});

test("carveTarget names the new service; core keeps its domain folder; packages are not moved", () => {
  const placement = {
    units: {
      "services/x/y": {
        carve: { sites: { name: "site-builder" }, academorix: { name: "approvals" } },
      },
      "packages/p/q": { carve: { sites: { name: "q" } } },
    },
  };
  assert.equal(
    carveTarget(placement, "services/x/y", "sites", "core").to,
    "services/sites/site-builder",
  );
  assert.equal(
    carveTarget(placement, "services/x/y", "academorix", "core").to,
    "services/x/approvals",
  );
  assert.equal(carveTarget(placement, "packages/p/q", "sites", "core"), null);
});

test("resolveIn finds a file, an extension, a folder index", () => {
  const set = new Set(["a/x.ts", "a/dir/index.tsx", "a/data.json"]);
  assert.equal(resolveIn(set, "a/x"), "a/x.ts");
  assert.equal(resolveIn(set, "a/dir"), "a/dir/index.tsx");
  assert.equal(resolveIn(set, "a/data.json"), "a/data.json");
  assert.equal(resolveIn(set, "a/none"), null);
});

test("a move rewrites the specifiers that reach it, leaves those that move together, and resolves after", () => {
  const root = mkdtempSync(join(tmpdir(), "pmove-"));
  const files = {
    "services/academy/fac/api.ts":
      'import { x } from "./util";\nimport { l } from "../../lib/log";\n',
    "services/academy/fac/util.ts": "export const x = 1;\n",
    "services/lib/log.ts": "export const l = 1;\n",
    "services/academy/sched/use.ts": 'import { x } from "../fac/util";\n',
  };
  try {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(root, dirname(f)), { recursive: true });
      writeFileSync(join(root, f), text);
    }
    const mapping = new Map([
      ["services/academy/fac/api.ts", "services/venue/fac/api.ts"],
      ["services/academy/fac/util.ts", "services/venue/fac/util.ts"],
    ]);
    const sim = simulateRewrites(root, Object.keys(files), mapping);
    assert.equal(sim.unresolvedAfter, 0);
    assert.deepEqual(sim.rewrites.map((r) => [r.file, r.from, r.to]).sort(), [
      ["services/academy/sched/use.ts", "../fac/util", "../../venue/fac/util"],
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("buildMoveMapping moves a unit whole and a carved service side by its rules", () => {
  const units = [
    { id: "services/academy/fac", kind: "service" },
    { id: "services/comms/mk", kind: "service" },
  ];
  const placement = {
    units: {
      "services/academy/fac": { product: "venue" },
      "services/comms/mk": { product: "academorix", carve: { sites: { name: "site-builder" } } },
    },
    fileRules: [{ unit: "services/comms/mk", match: "^site(\\.|-|$)", product: "sites" }],
  };
  const placer = makePlacer(placement);
  const files = [
    "services/academy/fac/a.ts",
    "services/comms/mk/site.ts",
    "services/comms/mk/campaigns.ts",
  ];
  const { mapping } = buildMoveMapping({ files, units, placement, placer });
  assert.equal(mapping.get("services/academy/fac/a.ts"), "services/venue/fac/a.ts");
  assert.equal(mapping.get("services/comms/mk/site.ts"), "services/sites/site-builder/site.ts");
  assert.equal(mapping.has("services/comms/mk/campaigns.ts"), false);
});

test("a file rule also matches the base name once a unit sits under src/modules", () => {
  const placer = makePlacer({
    units: { "services/a/b": { product: "desk" } },
    fileRules: [
      { unit: "services/a/b", match: "^approval-notices(\\.|-|$)", product: "academorix" },
    ],
  });
  const moved = "services/a/b/src/modules/m/functions/approval-notices.function.ts";
  assert.equal(placer.ofFile("services/a/b", moved).product, "academorix");
  assert.equal(
    placer.ofFile("services/a/b", "services/a/b/src/modules/m/other.ts").product,
    "desk",
  );
});

test("applyMapping moves with git, rewrites specifiers and path strings, is idempotent, never overwrites", () => {
  const root = mkdtempSync(join(tmpdir(), "papply-"));
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
  const files = {
    "services/academy/fac/api.ts": 'import { x } from "./util";\n',
    "services/academy/fac/util.ts": "export const x = 1;\n",
    "services/academy/sched/use.ts": 'import { x } from "../fac/util";\n',
    "ci/paths.json": '{ "unit": "services/academy/fac" }\n',
  };
  try {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(root, dirname(f)), { recursive: true });
      writeFileSync(join(root, f), text);
    }
    git("init", "-q");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
    const mapping = new Map([
      ["services/academy/fac/api.ts", "services/venue/fac/api.ts"],
      ["services/academy/fac/util.ts", "services/venue/fac/util.ts"],
    ]);
    const unitMoves = [{ from: "services/academy/fac", to: "services/venue/fac" }];
    const run = () =>
      applyMapping(root, git("ls-files").split("\n").filter(Boolean), mapping, { unitMoves });
    const first = run();
    assert.equal(first.moved, 2);
    assert.equal(first.conflicts.length, 0);
    assert.equal(first.unresolvedAfter, 0);
    assert.match(
      readFileSync(join(root, "services/academy/sched/use.ts"), "utf8"),
      /\.\.\/\.\.\/venue\/fac\/util/,
    );
    assert.match(readFileSync(join(root, "ci/paths.json"), "utf8"), /services\/venue\/fac/);
    assert.equal(existsSync(join(root, "services/venue/fac/api.ts")), true);
    assert.equal(existsSync(join(root, "services/academy/fac/api.ts")), false);
    git("add", "-A");
    const second = applyMapping(root, git("ls-files").split("\n").filter(Boolean), new Map(), {
      unitMoves: [],
    });
    assert.deepEqual(
      [second.moved, second.specifiersRewritten, second.stringFiles.length],
      [0, 0, 0],
    );
    // a straggler whose target exists is a conflict and is left alone
    mkdirSync(join(root, "services/academy/fac"), { recursive: true });
    writeFileSync(join(root, "services/academy/fac/api.ts"), "export const stray = 1;\n");
    git("add", "-A");
    const third = applyMapping(
      root,
      git("ls-files").split("\n").filter(Boolean),
      new Map([["services/academy/fac/api.ts", "services/venue/fac/api.ts"]]),
      { unitMoves: [] },
    );
    assert.deepEqual(third.conflicts, ["services/academy/fac/api.ts -> services/venue/fac/api.ts"]);
    assert.equal(
      readFileSync(join(root, "services/venue/fac/api.ts"), "utf8").includes("stray"),
      false,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a whole-unit mapping (carves off) moves every file of the unit to the unit's folder", () => {
  const units = [{ id: "services/comms/mk", kind: "service" }];
  const placement = {
    units: {
      "services/comms/mk": { product: "sites", carve: { academorix: { name: "campaigns" } } },
    },
    fileRules: [{ unit: "services/comms/mk", match: "^campaigns(\\.|-|$)", product: "academorix" }],
  };
  const placer = makePlacer(placement);
  const files = ["services/comms/mk/site.ts", "services/comms/mk/campaigns.ts"];
  const withCarves = buildMoveMapping({ files, units, placement, placer }).mapping;
  const whole = buildMoveMapping({ files, units, placement, placer }, { carves: false }).mapping;
  assert.equal(
    withCarves.get("services/comms/mk/campaigns.ts"),
    "services/comms/campaigns/campaigns.ts",
  );
  assert.equal(whole.get("services/comms/mk/campaigns.ts"), "services/sites/mk/campaigns.ts");
  assert.equal(whole.get("services/comms/mk/site.ts"), "services/sites/mk/site.ts");
});

test("a moved package is named in the services tsconfig paths, before the wildcard, once", () => {
  const entries = packagePathEntries(
    {
      name: "@academorix/venue",
      exports: {
        ".": { "academorix-source": "./src/index.ts", default: "./dist/index.mjs" },
        "./scene": { "academorix-source": "./src/scene/index.ts" },
      },
    },
    "packages/venue/venue",
  );
  assert.deepEqual(entries, [
    ["@academorix/venue", "../packages/venue/venue/src/index.ts"],
    ["@academorix/venue/scene", "../packages/venue/venue/src/scene/index.ts"],
  ]);
  const text = '{\n  "paths": {\n      "@academorix/*": [\n        "../x"\n      ]\n  }\n}\n';
  const once = addPathEntries(text, entries);
  assert.ok(once.indexOf('"@academorix/venue":') < once.indexOf('"@academorix/*"'));
  assert.equal(addPathEntries(once, entries), once);
});

test("--check: a missing, stale or hand-edited map fails, the regenerated one passes", () => {
  const dir = mkdtempSync(join(tmpdir(), "pmap-check-"));
  try {
    const target = join(dir, "product-map.json");
    const doc = {
      version: 1,
      units: [{ id: "apps/academorix/console", product: "academorix" }],
      crossings: [],
    };
    assert.equal(mapIsCurrent(target, doc), false, "missing");
    // stale: a unit the tree no longer has is still listed
    writeFileSync(
      target,
      render({ ...doc, units: [...doc.units, { id: "apps/gone", product: null }] }),
    );
    assert.equal(mapIsCurrent(target, doc), false, "stale");
    // the same data in another layout is not the generator's output either
    writeFileSync(target, JSON.stringify(doc));
    assert.equal(mapIsCurrent(target, doc), false, "hand-edited");
    writeFileSync(target, render(doc));
    assert.equal(mapIsCurrent(target, doc), true, "regenerated");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the CI gate runs the drift check: product:map:check in full-checks' static checks", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
  const { scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(
    scripts["product:map"],
    "node packages/academorix/cli/src/core/scripts/structure/product-map.script.mjs",
  );
  assert.equal(
    scripts["product:map:check"],
    "node packages/academorix/cli/src/core/scripts/structure/product-map.script.mjs --check",
  );
  const sh = readFileSync(
    join(root, "packages/academorix/cli/src/core/scripts/ci/full-checks.sh"),
    "utf8",
  );
  const start = sh.indexOf("static_checks() {");
  const statics = sh.slice(start, sh.indexOf("\n}", start));
  assert.match(statics, /^ {2}run "product:map:check" pnpm product:map:check$/m);
});
