// node packages/academorix/cli/__tests__/check/guard-queries.test.mjs  (pnpm academorix test check)
import assert from "node:assert/strict";
import {
  applyAllow,
  ARRAY_PARAM_ALLOW,
  arrayLiteralCopies,
  arrayParamProblems,
  directQueries,
  isEndpointFile,
  loadTypeScript,
  MIN_COVERED_FILES,
  MIN_EXECUTE_CALLS,
  placeholders,
} from "../../src/core/scripts/check/guard-queries.script.mjs";

// A planted direct query fails, wherever it sits.
assert.deepEqual(
  directQueries(`const orm = await getOrm();\nconst r = await orm.em.find(Row, {});`),
  [2],
);
assert.deepEqual(
  directQueries(`const rows = await orm\n  .em.fork().getConnection().execute("x");`),
  [1],
);
assert.deepEqual(directQueries(`x(); await orm . em.fork().execute("select 1");`), [1]);

// The tenant em inside withTenant is fine.
assert.deepEqual(
  directQueries(`return withTenant(orm, a, (em) => em.find(Row, {}));\nawait em.execute("x");`),
  [],
);

// An allow marker on the line or up to two lines above, with a reason.
assert.deepEqual(
  directQueries(`// guard-queries: global known_tenants\nconst r = orm.em.fork();`),
  [],
);
assert.deepEqual(
  directQueries(`// guard-queries: global index\n\n\nconst r = orm.em.fork();`),
  [4],
);
assert.deepEqual(directQueries(`const r = orm.em.fork(); // guard-queries: global cron index`), []);
assert.deepEqual(directQueries(`// guard-queries: global\nconst r = orm.em.fork();`), [2]);

// Comments mentioning orm.em are ignored.
assert.deepEqual(directQueries(`// never use orm.em here\n * orm.em is global`), []);

// Endpoint files only, never tests.
assert.equal(isEndpointFile("care/documents/src/modules/documents/actions/api.action.ts"), true);
assert.equal(
  isEndpointFile("academorix/development/src/modules/development/actions/api-goals.action.ts"),
  true,
);
assert.equal(isEndpointFile("care/documents/api.test.ts"), false);
// After the unit-standard move an endpoint lives in <verb>-<noun>.action.ts or <noun>.query.ts.
assert.equal(isEndpointFile("care/documents/src/modules/forms/actions/sign-form.action.ts"), true);
assert.equal(isEndpointFile("care/documents/src/modules/forms/queries/list-forms.query.ts"), true);
assert.equal(
  isEndpointFile("care/documents/src/modules/forms/actions/__tests__/sign-form.action.test.ts"),
  false,
);
assert.equal(isEndpointFile("care/documents/src/modules/forms/models/form.model.ts"), false);
assert.equal(isEndpointFile("care/documents/internal.ts"), false);
assert.equal(isEndpointFile("id/identity/src/modules/identity/actions/api-keys.action.ts"), true);

console.log("guard-queries self-test passed");

// The floor is the coverage of 17 Nov 2026: a smaller one would let a rename switch the guard off.
assert.equal(MIN_COVERED_FILES, 650);

// ---- Rule 2, array-param-into-raw-sql (ACA-683 #8d d6) -------------------------------------
// Planted sources, type-checked in memory against a stub of the MikroORM surface the rule reads.

const ts = loadTypeScript();
const ORM = `
export declare class Connection { execute<T = unknown>(sql: string, params?: unknown[]): Promise<T>; }
export declare class EntityManager {
  execute<T = unknown>(sql: string, params?: unknown[]): Promise<T>;
  getConnection(): Connection;
}
export declare const pgArrayLiteral: (xs: readonly string[]) => string;
export declare class Runner { execute(name: string, args?: unknown[]): Promise<void>; }
`;
const options = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ES2022,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  noEmit: true,
  types: [],
  lib: ["lib.es2022.d.ts"],
};

/** The rule's problems (line + message) in one planted source. */
function planted(body) {
  const files = new Map([
    ["/planted/orm.ts", ORM],
    [
      "/planted/case.ts",
      `import { EntityManager, Runner, pgArrayLiteral } from "./orm";\n` +
        `declare const em: EntityManager;\ndeclare const runner: Runner;\n${body}\n`,
    ],
  ]);
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (name, lang, ...rest) =>
    files.has(name) ? ts.createSourceFile(name, files.get(name), lang) : read(name, lang, ...rest);
  const exists = host.fileExists.bind(host);
  host.fileExists = (f) => files.has(f) || exists(f);
  const readFile = host.readFile.bind(host);
  host.readFile = (f) => files.get(f) ?? readFile(f);
  const dirExists = host.directoryExists?.bind(host);
  host.directoryExists = (d) => d === "/planted" || (dirExists ? dirExists(d) : false);
  const program = ts.createProgram({ rootNames: ["/planted/case.ts"], options, host });
  // The planted source type-checks (so the stub resolved and no receiver is `any`).
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
  assert.deepEqual(diagnostics, [], body);
  const r = arrayParamProblems(
    ts,
    program.getTypeChecker(),
    program.getSourceFile("/planted/case.ts"),
  );
  return { ...r, lines: r.problems.map((p) => p.line - 3) };
}

// FAIL: a JS array bound into ANY(?::type[]) (the matchesOf / sourcesBySha shape); line numbers
// below count from the first planted line.
assert.deepEqual(
  planted(
    `const ids: string[] = [];\nem.execute("SELECT 1 FROM t WHERE id = ANY(?::uuid[])", [ids]);`,
  ).lines,
  [2],
);
// ... next to a scalar (the second param is the array).
assert.deepEqual(
  planted(
    `function matchesOf(xs: string[], b: string) {\n  return em.execute(\n    "SELECT 1 FROM h WHERE p = ANY(?::text[]) OR b = ?",\n    [xs, b],\n  );\n}`,
  ).problems.map((p) => [p.line - 3, p.fn]),
  [[4, "matchesOf"]],
);
// ... readonly, nullable, a tuple, a generic, and a Set spread into an array: all arrays.
for (const decl of [
  "declare const xs: readonly string[];",
  "declare const xs: string[] | null;",
  "declare const xs: [string, string];",
  "const xs = [...new Set(['a'])];",
])
  assert.deepEqual(
    planted(`${decl}\nem.execute("SELECT 1 WHERE x = ANY(?::text[])", [xs]);`).lines,
    [2],
    decl,
  );
assert.deepEqual(
  planted(
    `function f<T extends string[]>(xs: T) {\n  return em.execute("SELECT 1 WHERE x = ANY(?::text[])", [xs]);\n}`,
  ).lines,
  [2],
);
// ... through getConnection(), a params variable, and a spread of arrays.
assert.deepEqual(
  planted(
    `const xs = ["a"];\nem.getConnection().execute("SELECT 1 WHERE x = ANY(?::text[])", [xs]);`,
  ).lines,
  [2],
);
assert.deepEqual(
  planted(`const params = [["a"]];\nem.execute("SELECT 1 WHERE x = ANY(?::text[])", params);`)
    .lines,
  [2],
);
assert.deepEqual(
  planted(`const all = [["a"]];\nem.execute("SELECT 1 WHERE x = ANY(?::text[])", [...all]);`).lines,
  [2],
);
// FAIL: ANY(?) without a cast (the api-connect shape), even with a string param.
assert.deepEqual(
  planted(`em.execute("SELECT 1 FROM t WHERE r = ANY(?)", ["{a}"]);`).problems.map(
    (p) => p.message,
  ),
  ["ANY(?) without a ::<type>[] cast"],
);
assert.equal(
  planted(`em.execute("SELECT 1 FROM t WHERE r <> ALL( ? )", ["{a}"]);`).lines.length,
  1,
);
// FAIL: an array interpolated into ANY(${…}).
assert.deepEqual(
  planted("const ids = ['a'];\nem.execute(`SELECT 1 FROM t WHERE id = ANY(${ids})`);").lines,
  [2],
);
// FAIL: a constant with its own `?` is read, so the array is still numbered right.
assert.deepEqual(
  planted(
    "const WHERE = `a = ?`;\nconst ids = ['x'];\nem.execute(`SELECT 1 FROM t WHERE ${WHERE} AND id = ANY(?::uuid[])`, [1, ids]);",
  ).lines,
  [3],
);

// PASS: pgArrayLiteral, a scalar against an array column, IN (?) (the comma list SQL wants),
// no params, another class's execute, unknown params, and a constant `?` before an IN (?).
for (const body of [
  `const ids = ["a"];\nem.execute("SELECT 1 FROM t WHERE id = ANY(?::uuid[])", [pgArrayLiteral(ids)]);`,
  `em.execute("SELECT 1 FROM t WHERE ? = ANY(tags)", ["x"]);`,
  `const ids = ["a", "b"];\nem.execute("SELECT 1 FROM t WHERE id IN ( ? )", [ids]);`,
  `em.execute("SELECT 1 FROM t WHERE id = ANY('{}'::uuid[])");`,
  `runner.execute("x = ANY(?::text[])", [["a"]]);`,
  `const params: unknown[] = [];\nem.execute("SELECT 1 WHERE x = ANY(?::text[])", params);`,
  "const W = `a = ?`;\nconst ids = ['x'];\nem.execute(`SELECT 1 FROM t WHERE ${W} AND id IN (?)`, [1, ids]);",
])
  assert.deepEqual(planted(body).problems, [], body);
// Every planted execute on an EntityManager counts as a checked call; another class's does not.
assert.equal(planted(`em.execute("SELECT 1");\nrunner.execute("x");`).calls, 1);

// Placeholders: ?? and \? are not placeholders; numbering stops being sure at unknown text.
assert.deepEqual(placeholders("a = ? AND b IN (?) AND ?? = ? AND c = \\?").list, [
  { inList: false },
  { inList: true },
  { inList: false },
]);
assert.equal(placeholders("a = ? \u0001 b = ?").reliable, 1);

// The allow-list: every entry names a file, a function and a reason; an entry drops only its own
// function's problems, and an entry that matches nothing is reported.
for (const a of ARRAY_PARAM_ALLOW) {
  assert.match(a.file, /^services\/.+\.ts$/);
  assert.ok(a.fn.length > 0 && a.reason.length > 10, a.file);
}
// The scan's three hits are fixed: none of them may come back through the allow-list.
for (const fn of ["matchesOf", "sourcesBySha", "connectPayoutPayments"])
  assert.ok(!ARRAY_PARAM_ALLOW.some((a) => a.fn === fn), fn);
{
  const allow = [
    { file: "services/a.ts", fn: "f", reason: "a planted reason" },
    { file: "services/b.ts", fn: "g", reason: "a planted reason" },
  ];
  const r = applyAllow(
    [
      { file: "services/a.ts", fn: "f", line: 1, message: "m" },
      { file: "services/a.ts", fn: "other", line: 2, message: "m" },
    ],
    allow,
  );
  assert.deepEqual(
    r.kept.map((p) => p.fn),
    ["other"],
  );
  assert.deepEqual(
    r.unused.map((a) => a.file),
    ["services/b.ts"],
  );
}
assert.equal(MIN_EXECUTE_CALLS, 2100);

console.log("guard-queries array-param self-test passed");

// Rule 3 (ACA-3001): a local array literal builder fails; the shared one, a mapped call to it and
// inline use do not; a marked non-array builder passes.
{
  const copies = (src) =>
    arrayLiteralCopies(ts, ts.createSourceFile("x.ts", src, ts.ScriptTarget.Latest, true)).map(
      (p) => `${p.line}:${p.fn}`,
    );
  assert.deepEqual(
    copies('const pgArray = (xs: readonly string[]): string => `{${xs.join(",")}}`;'),
    ["1:pgArray"],
  );
  assert.deepEqual(
    copies(
      'const a = 1;\nexport function pgArray(v: readonly string[]): string {\n  return `{${v.map((x) => `"${x}"`).join(",")}}`;\n}',
    ),
    ["2:pgArray"],
  );
  assert.deepEqual(
    copies('function f() {\n  const pg = (ids: string[]) => `{${ids.join(",")}}`;\n}'),
    ["2:pg"],
  );
  assert.deepEqual(
    copies(
      'const uuids = (ids: string[]) => pgArrayLiteral(ids.map((u) => fromPublicId("user", u)));',
    ),
    [],
  );
  assert.deepEqual(copies('await em.execute(sql, [`{${ids.join(",")}}`]);'), []);
  assert.deepEqual(copies('const csv = (xs: string[]) => `${xs.join(",")}`;'), []);
  assert.deepEqual(copies('const semi = (xs: string[]) => `{${xs.join(";")}}`;'), []);
  assert.deepEqual(
    copies(
      '// guard-queries: not-array a JSON object\nconst obj = (kv: string[]) => `{${kv.join(",")}}`;',
    ),
    [],
  );
}
console.log("guard-queries array-literal-copy self-test passed");
