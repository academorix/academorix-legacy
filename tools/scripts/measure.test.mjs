// node --test tools/scripts/measure.test.mjs  (pnpm measures:test)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apiCallLines,
  buildMeasures,
  duplicateKind,
  duplicationOf,
  matchingClose,
  percentile,
  render,
  significantLines,
  unmeasuredFinding,
  unmeasuredProblem,
} from "./measure.mjs";

test("matchingClose skips strings, templates, regexes and comments", () => {
  const src = `f(")", ')', \`a\${g("}")}b)\`, /[)]\\)/.test(x), 4 / 2, // )\n /* ) */ z)`;
  assert.equal(matchingClose(src, 1), src.length - 1);
  assert.equal(matchingClose("f(a, [b, {c: 1}]", 1), -1);
  assert.equal(matchingClose("x = {a: (1)}", 4), 11);
});

test("apiCallLines measures from the api line to the closing parenthesis", () => {
  const text = [
    `import { api } from "encore.dev/api";`, // 1
    `export const a = api(`, // 2
    `  { expose: true },`,
    `  async () => {`,
    `    return "}) not the end";`,
    `  },`,
    `);`, // 7
    `export const b = api<{ x: () => void }, Out>({ expose: false }, async () => {});`, // 8
    `export const c = api.raw({ expose: true }, (req, res) => {`, // 9
    `  res.end(\`)\`);`,
    `});`, // 11
  ].join("\n");
  assert.equal(apiCallLines(text, 2), 6);
  assert.equal(apiCallLines(text, 8), 1);
  assert.equal(apiCallLines(text, 9), 3);
  assert.equal(apiCallLines(text, 1), null);
  assert.equal(apiCallLines(text, 99), null);
});

test("percentile is nearest rank", () => {
  const s = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(percentile(s, 50), 5);
  assert.equal(percentile(s, 90), 9);
  assert.equal(percentile([], 50), null);
});

test("significantLines drops blanks, comments and imports (also multi-line ones)", () => {
  const text = `import { a,\n  b } from "x";\nimport "side";\n\n// note\n/** doc\n * more\n */\n  const x = 1;\nexport const y = 2; // tail\n`;
  assert.deepEqual(significantLines(text), ["const x = 1;", "export const y = 2; // tail"]);
});

test("duplicationOf counts lines that occur in at least half the files", () => {
  const files = ["a\nb\nc", "a\nb\nd", "a\ne\nf", "a\ng\nh"];
  // `a` is in all four, `b` in two of four (half): shared. c..h are single.
  const d = duplicationOf(files);
  assert.deepEqual(d, { files: 4, lines: 12, sharedLines: 6, sharedShare: 50 });
  assert.deepEqual(duplicationOf(["a"]), { files: 1, lines: 1, sharedLines: 0, sharedShare: 0 });
  assert.deepEqual(duplicationOf([]), { files: 0, lines: 0, sharedLines: 0, sharedShare: 0 });
});

const FILES = [
  { path: "services/g/s/encore.service.ts", text: `export default new Service("alpha");\n` },
  {
    path: "services/g/s/api.ts",
    text: [
      `export const list = api(`,
      `  { expose: true },`,
      `  async () => guard(async () => {`,
      `    const a = tenantCaller();`,
      `    requirePermission(a, "x");`,
      `    if (can(a, "y")) throw APIError.notFound("n");`,
      `    throw coded.badRequest("n"); const v = w as never as any; const q = x as unknown as Y;`,
      `    return withTenant(o, t, fromPublicId(id));`,
      `  }),`,
      `);`,
      `export function can(a) { return true; } // function can( is a declaration`,
      ``,
    ].join("\n"),
  },
  { path: "services/g/s/api.test.ts", text: `a\nb\nc\nd as never\n` },
  { path: "services/g/s/types.d.ts", text: `x as never` },
  { path: "services/g/s/db.ts", text: `import { a } from "b";\nconst x = 1;\n` },
  { path: "services/g/t/encore.service.ts", text: `export default new Service("beta");\n` },
  { path: "services/g/t/db.ts", text: `const x = 1;\nconst y = 2;\n` },
  { path: "services/lib/errors.ts", text: `export const e = f as never;\n` },
  { path: "services/vite.config.ts", text: `export default {};\n` },
  { path: "apps/console/package.json", text: "" },
  { path: "apps/console/src/a.tsx", text: `const a = b as any; const c = d as any;` },
  { path: "apps/console/src/a.test.tsx", text: `x as any` },
  { path: "packages/academorix/api/src/x.ts", text: `y as unknown as Z` },
  { path: "apps/orphan/x.ts", text: `y as any` },
];
const doc = buildMeasures({
  files: FILES,
  packageDirs: ["apps/console", "packages/academorix/api"],
  inventory: {
    endpoints: [
      { service: "alpha", endpoint: "list", source: "services/g/s/api.ts:1" },
      { service: "alpha", endpoint: "gone", source: "services/g/s/api.ts:1" },
      { service: "alpha", endpoint: "lost", source: "services/g/s/missing.ts:1" },
    ],
  },
  actions: { actions: [{ key: "alpha.list" }, { key: "alpha.lost" }] },
});

test("totals count services, source and test lines", () => {
  assert.equal(doc.totals.services, 2);
  assert.equal(doc.totals.testFiles, 1);
  assert.equal(doc.totals.testLines, 4);
  assert.equal(doc.totals.sourceFiles, 7);
  assert.equal(doc.totals.endpoints, 2);
});

test("casts are counted per service and total, tests and .d.ts skipped", () => {
  assert.deepEqual(doc.services.alpha.casts, { asAny: 1, asNever: 1, asUnknownAs: 1 });
  assert.deepEqual(doc.unowned["@lib"].casts, { asAny: 0, asNever: 1, asUnknownAs: 0 });
  assert.deepEqual(doc.casts.services, { asAny: 1, asNever: 2, asUnknownAs: 1 });
  assert.ok("@(root)" in doc.unowned);
});

test("workspace casts use the nearest package.json and skip tests", () => {
  assert.deepEqual(doc.casts.workspaces, {
    "apps/console": { asAny: 2, asNever: 0, asUnknownAs: 0 },
    "packages/academorix/api": { asAny: 0, asNever: 0, asUnknownAs: 1 },
  });
});

test("ceremony counts calls, not declarations", () => {
  const c = doc.ceremony;
  assert.equal(c.guard, 1);
  assert.equal(c.tenantCaller, 1);
  assert.equal(c.requirePermission, 1);
  assert.equal(c.can, 1);
  assert.equal(c.coded, 1);
  assert.equal(c.apiError, 1);
  assert.equal(c.withTenant, 1);
  assert.equal(c.fromPublicId, 1);
  assert.equal(c.defineEndpoint, 0);
});

test("handlers: only endpoints in the actions catalogue count; unreadable ones are reported", () => {
  assert.equal(doc.handlers.endpoints, 2);
  assert.equal(doc.handlers.unmeasured, 1);
  assert.deepEqual(doc.handlers.largest, [
    { key: "alpha.list", lines: 10, source: "services/g/s/api.ts:1" },
  ]);
  assert.deepEqual(doc.services.alpha.handlers, { endpoints: 2, median: 10, p90: 10, max: 10 });
  assert.equal(doc.services.beta.handlers.endpoints, 0);
});

test("duplication is reported per kind, including kinds with no files", () => {
  assert.deepEqual(doc.duplication["db.ts"], {
    files: 2,
    lines: 4,
    sharedLines: 3,
    sharedShare: 100,
  });
  assert.deepEqual(doc.duplication["orm.ts"], {
    files: 0,
    lines: 0,
    sharedLines: 0,
    sharedShare: 0,
  });
  const keys = Object.keys(doc.duplication);
  assert.deepEqual(keys, [...keys].sort());
});

test("output is deterministic whatever the input order", () => {
  const again = buildMeasures({
    files: [...FILES].reverse(),
    packageDirs: ["packages/academorix/api", "apps/console"],
    inventory: { endpoints: [] },
  });
  const first = buildMeasures({
    files: FILES,
    packageDirs: ["apps/console", "packages/academorix/api"],
    inventory: { endpoints: [] },
  });
  assert.equal(render(again), render(first));
  assert.match(doc.note, /^Generated by tools\/scripts\/measure\.mjs - do not edit\./);
});

test("the kind of a file comes from its basename wherever it sits in the service", () => {
  assert.equal(duplicateKind("services/x/db.ts"), "db.ts");
  assert.equal(duplicateKind("services/x/src/infra/db.ts"), "db.ts");
  assert.equal(duplicateKind("services/x/src/modules/m/isolation.test.ts"), "isolation.test.ts");
  assert.equal(duplicateKind("services/x/src/infra/db.test.ts"), null);
  assert.equal(duplicateKind("services/x/src/infra/mydb.ts"), null);
  assert.equal(duplicateKind("services/x/generated/db.ts"), null);
  assert.equal(duplicateKind("services/x/src/db.generated.ts"), null);
  const nested = buildMeasures({
    files: [
      { path: "services/g/s/encore.service.ts", text: `new Service("alpha");\n` },
      { path: "services/g/s/src/infra/db.ts", text: `const x = 1;\nconst y = 2;\n` },
      { path: "services/g/s/src/infra/db.test.ts", text: `const x = 1;\n` },
      { path: "services/g/s/generated/db.ts", text: `const x = 1;\n` },
      { path: "services/g/t/encore.service.ts", text: `new Service("beta");\n` },
      { path: "services/g/t/db.ts", text: `const x = 1;\nconst z = 3;\n` },
    ],
  });
  // two db.ts files count (the nested one included; the test file and the generated copy do
  // not); with two files a line in one of them is in half the files, so every line is shared
  assert.deepEqual(nested.duplication["db.ts"], {
    files: 2,
    lines: 4,
    sharedLines: 4,
    sharedShare: 100,
  });
});

test("unmeasured handlers are a problem above the floor, and a report-only error finding", () => {
  const withUnmeasured = (n) => ({ handlers: { unmeasured: n } });
  assert.equal(unmeasuredProblem(withUnmeasured(0)), null);
  assert.match(unmeasuredProblem(withUnmeasured(1)), /1 handler could not be measured/);
  assert.match(unmeasuredProblem(withUnmeasured(3)), /--allow-unmeasured/);
  assert.equal(unmeasuredProblem(withUnmeasured(2), 2), null);
  assert.match(unmeasuredProblem(withUnmeasured(3), 2), /allowed: 2/);
  // The fixture above has one unreadable endpoint: it must be a problem.
  assert.ok(unmeasuredProblem(doc));
  const f = unmeasuredFinding(2);
  assert.equal(f.severity, "error");
  assert.equal(f.blocking, false);
  assert.equal(f.rule, "unmeasured");
});
