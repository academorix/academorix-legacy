// node --test packages/academorix/cli/__tests__/check/cast-baseline.test.mjs  (pnpm academorix test check)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BASELINE_PATH,
  buildBaseline,
  compareCasts,
  countCasts,
  countWorkspaces,
  isCounted,
  isTestFile,
  readBaseline,
  rekeyBaseline,
  render,
  stripComments,
  totals,
  workspaceOf,
} from "../../src/core/scripts/check/cast-baseline.script.mjs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

// ---- fixtures, in memory -------------------------------------------------------------------
const FILES = {
  "services/care/safety/a.ts": "const x = y as never;\nconst z = (w as unknown as T) as never;\n",
  "services/care/safety/a.test.ts": "const x = y as never;\nconst q = r as any;\n",
  "services/care/medical/b.ts": "const x = y as unknown as T;\n",
  "services/platform/service-kit/c.ts":
    "// a note about as never\n/* as never */\nconst a = b as never; // as never here\n",
  "services/platform/service-kit/d.tsx": "/*\n * as never in a block\n */\nconst a = b as any;\n",
  "services/platform/service-kit/node_modules/e.ts": "x as never",
  "services/platform/service-kit/generated/f.ts": "x as never",
  "services/platform/service-kit/g.generated.ts": "x as never",
  "services/platform/service-kit/h.d.ts": "x as never",
  "services/platform/service-kit/i.js": "x as never",
  "services/encore.app": "x as never",
  "apps/academorix/console/src/j.tsx": "const a = b as never;\n",
  "apps/academorix/console/dist/k.ts": "x as never",
  "packages/academorix/domain/src/l.ts": "const a = b as never;\n",
  "packages/academorix/domain/src/l.spec.ts": "const a = b as never;\n",
  "packages/figentra/db/m.ts": "const a = b as unknown as never;\n",
  "tools/scripts/n.ts": "x as never",
};
const files = Object.keys(FILES);
const read = (p) => FILES[p];

test("workspace names: services group, apps folder, package folder", () => {
  assert.equal(workspaceOf("services/care/safety/a.ts"), "services/care");
  assert.equal(workspaceOf("services/platform/service-kit/c.ts"), "services/platform/service-kit");
  assert.equal(workspaceOf("services/encore.app"), null);
  assert.equal(workspaceOf("apps/academorix/console/src/j.tsx"), "apps/academorix/console");
  assert.equal(workspaceOf("apps/e2e/src/__tests__/a.spec.ts"), "apps/e2e");
  assert.equal(workspaceOf("apps/academorix/x.ts"), null);
  assert.equal(workspaceOf("packages/academorix/domain/src/l.ts"), "packages/academorix/domain");
  assert.equal(workspaceOf("packages/academorix/x.ts"), null);
  assert.equal(workspaceOf("tools/scripts/n.ts"), null);
});

test("which files are read", () => {
  assert.ok(isCounted("services/platform/service-kit/c.ts"));
  assert.ok(isCounted("apps/academorix/console/src/j.tsx"));
  for (const p of [
    "services/platform/service-kit/node_modules/e.ts",
    "services/platform/service-kit/generated/f.ts",
    "services/platform/service-kit/g.generated.ts",
    "services/platform/service-kit/h.d.ts",
    "services/platform/service-kit/i.js",
    "apps/academorix/console/dist/k.ts",
    "apps/academorix/mobile/.expo/x.ts",
    "apps/academorix/landing/.next/x.ts",
    "services/platform/service-kit/.turbo/x.ts",
    "services/platform/service-kit/encore.gen/x.ts",
  ])
    assert.equal(isCounted(p), false, p);
  assert.ok(isTestFile("services/care/safety/a.test.ts"));
  assert.ok(isTestFile("packages/x/y/l.spec.tsx"));
  assert.equal(isTestFile("services/academorix/people/src/__tests__/testing.ts"), false);
});

test("comments are not casts", () => {
  assert.equal(countCasts("// as never\n").never, 0);
  assert.equal(countCasts("/* as never */\n").never, 0);
  assert.equal(countCasts("/*\n * as any\n */\nx as any\n").any, 1);
  assert.equal(countCasts("const a = b as never; // as never\n").never, 1);
  assert.equal(stripComments("a\n// b\nc"), "a\nc");
});

test("words inside a double-quoted string are not casts", () => {
  assert.equal(countCasts('{ "Preview the app as any role": "x" }\n').any, 0);
  assert.equal(countCasts('const a = "as never"; b as never\n').never, 1);
  assert.equal(countCasts('f("a", b as any)\n').any, 1);
});

test("each cast is counted once, and `as unknown as never` is one of each", () => {
  assert.deepEqual(countCasts("a as never; b as never"), { never: 2, unknownAs: 0, any: 0 });
  assert.deepEqual(countCasts("a as unknown as never"), { never: 1, unknownAs: 1, any: 0 });
  assert.deepEqual(countCasts("const neverAs = 1; as nevertheless"), {
    never: 0,
    unknownAs: 0,
    any: 0,
  });
});

test("counts per workspace, tests apart, skipped files left out", () => {
  const got = countWorkspaces(files, read);
  assert.deepEqual(Object.keys(got), [
    "apps/academorix/console",
    "packages/academorix/domain",
    "packages/figentra/db",
    "services/care",
    "services/platform/service-kit",
  ]);
  assert.deepEqual(got["services/care"], {
    never: 2,
    unknownAs: 2,
    any: 0,
    tests: { never: 1, unknownAs: 0, any: 1 },
  });
  assert.deepEqual(got["services/platform/service-kit"], {
    never: 1,
    unknownAs: 0,
    any: 1,
    tests: { never: 0, unknownAs: 0, any: 0 },
  });
  assert.equal(got["apps/academorix/console"].never, 1);
  assert.equal(got["packages/academorix/domain"].tests.never, 1);
  assert.equal(got["packages/figentra/db"].unknownAs, 1);
  assert.deepEqual(totals(got).source, { never: 6, unknownAs: 3, any: 1 });
});

test("the output is deterministic whatever the file order", () => {
  const a = render({ workspaces: countWorkspaces(files, read) });
  const b = render({ workspaces: countWorkspaces([...files].reverse(), read) });
  assert.equal(a, b);
  assert.doesNotMatch(a, /\d{4}-\d{2}-\d{2}/);
});

test("a rise warns, a fall is info and fixable, a new workspace is info", () => {
  const current = countWorkspaces(files, read);
  const baseline = {
    workspaces: JSON.parse(JSON.stringify(current)),
  };
  assert.deepEqual(compareCasts({ baseline, current }), []);

  baseline.workspaces["services/care"].never = 1;
  baseline.workspaces["services/platform/service-kit"].any = 5;
  delete baseline.workspaces["apps/academorix/console"];
  const list = compareCasts({ baseline, current });
  const rose = list.find((f) => f.rule === "cast-count-rose");
  assert.equal(rose.severity, "warn");
  assert.match(rose.message, /services\/care/);
  assert.match(rose.message, /`as never`/);
  assert.match(rose.message, /baseline 1, now 2/);
  const fell = list.find((f) => f.rule === "cast-count-fell");
  assert.equal(fell.severity, "info");
  assert.equal(fell.fixable, true);
  assert.match(fell.fix, /pnpm academorix check casts/);
  assert.match(fell.message, /baseline 5, now 1/);
  const fresh = list.find((f) => f.rule === "workspace-new");
  assert.match(fresh.message, /apps\/academorix\/console/);
  assert.ok(list.every((f) => f.check === "casts" && f.blocking === false));
  assert.equal(list.length, 3);
});

test("test casts are compared on their own", () => {
  const current = countWorkspaces(files, read);
  const baseline = { workspaces: JSON.parse(JSON.stringify(current)) };
  baseline.workspaces["services/care"].tests.never = 0;
  const [f, ...rest] = compareCasts({ baseline, current });
  assert.equal(rest.length, 0);
  assert.equal(f.rule, "cast-count-rose");
  assert.match(f.message, /as never \(tests\)/);
});

test("--write refuses a rise unless it is allowed, and lowers freely", () => {
  const current = countWorkspaces(files, read);
  const previous = { workspaces: JSON.parse(JSON.stringify(current)) };
  previous.workspaces["services/care"].never = 1;
  assert.throws(() => buildBaseline({ previous, current }), /refusing to raise/);
  const allowed = buildBaseline({ previous, current, allowRise: true });
  assert.equal(allowed.workspaces["services/care"].never, 2);

  const higher = { workspaces: JSON.parse(JSON.stringify(current)) };
  higher.workspaces["services/platform/service-kit"].any = 9;
  const lowered = buildBaseline({ previous: higher, current });
  assert.equal(lowered.workspaces["services/platform/service-kit"].any, 1);

  const first = buildBaseline({ previous: null, current });
  assert.match(first.note, /only go down/);
  assert.equal("date" in first, false);
});

test("the committed baseline, when there is one, is well formed", () => {
  const doc = readBaseline(root);
  if (!doc) return;
  assert.ok(typeof doc.note === "string" && doc.note.length > 0);
  assert.equal(doc.version, 1);
  assert.ok(Object.keys(doc.workspaces).length > 10);
  for (const row of Object.values(doc.workspaces))
    for (const k of ["never", "unknownAs", "any"]) {
      assert.ok(Number.isInteger(row[k]) && row[k] >= 0);
      assert.ok(Number.isInteger(row.tests[k]) && row.tests[k] >= 0);
    }
  assert.ok(BASELINE_PATH.endsWith("cast-baseline.json"));
});

const row = (never, unknownAs = 0, tests = {}) => ({
  never,
  unknownAs,
  any: 0,
  tests: { never: 0, unknownAs: 0, any: 0, ...tests },
});

test("re-key: a workspace's numbers follow its files, split by their own counts, every number kept whole", () => {
  const baseline = {
    workspaces: {
      "services/academy": row(10, 1, { never: 3 }),
      "apps/console": row(4),
      "packages/figentra/db": row(2),
    },
  };
  const counts = {
    "services/academy/people/a.ts": { never: 6, unknownAs: 1, any: 0 },
    "services/academy/front-desk/b.ts": { never: 3, unknownAs: 0, any: 0 },
    "services/academy/front-desk/b.test.ts": { never: 2, unknownAs: 0, any: 0 },
    "apps/console/src/c.tsx": { never: 5, unknownAs: 0, any: 0 },
    "packages/figentra/db/src/d.ts": { never: 2, unknownAs: 0, any: 0 },
  };
  const moves = {
    "services/academy/people/a.ts": "services/academorix/people/src/a.ts",
    "services/academy/front-desk/b.ts": "services/desk/front-desk/src/b.ts",
    "services/academy/front-desk/b.test.ts": "services/desk/front-desk/src/__tests__/b.test.ts",
    "apps/console/src/c.tsx": "apps/academorix/console/src/c.tsx",
  };
  const doc = rekeyBaseline({ baseline, counts, moves });
  assert.deepEqual(Object.keys(doc.workspaces), [
    "apps/academorix/console",
    "packages/figentra/db",
    "services/academorix",
    "services/desk",
  ]);
  // 10 split 6:3 -> 6.67 / 3.33 -> 7 / 3; the one unknown-as goes where its file went; the test casts all went to desk
  assert.deepEqual(doc.workspaces["services/academorix"], row(7, 1));
  assert.deepEqual(doc.workspaces["services/desk"], row(3, 0, { never: 3 }));
  assert.deepEqual(doc.workspaces["apps/academorix/console"], row(4));
  assert.deepEqual(doc.workspaces["packages/figentra/db"], row(2));
  const sum = (w) => Object.values(w).reduce((n, r) => n + r.never + r.tests.never, 0);
  assert.equal(sum(doc.workspaces), sum(baseline.workspaces));
});

test("re-key: a file the old tree did not count brings its own casts to where it sits now; a gone file brings nothing", () => {
  const baseline = { workspaces: { "services/care": row(1) } };
  const counts = {
    "tests/e2e/api/a.spec.ts": { never: 2, unknownAs: 1, any: 0 },
    "tools/scripts/n.ts": { never: 5, unknownAs: 0, any: 0 },
    "services/care/safety/s.ts": { never: 1, unknownAs: 0, any: 0 },
    "services/care/safety/gone.ts": { never: 4, unknownAs: 0, any: 0 },
  };
  const moves = {
    "tests/e2e/api/a.spec.ts": "apps/e2e/src/__tests__/api/a.spec.ts",
    "services/care/safety/gone.ts": null,
  };
  const doc = rekeyBaseline({ baseline, counts, moves });
  assert.deepEqual(doc.workspaces["apps/e2e"], row(0, 0, { never: 2, unknownAs: 1 }));
  assert.deepEqual(doc.workspaces["services/care"], row(1));
  assert.ok(!Object.keys(doc.workspaces).some((k) => k.startsWith("tools")));
});
