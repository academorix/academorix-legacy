// Query guard (row 14.26, services/README.md "Conventions"): an endpoint file never queries
// through the global EntityManager. node packages/academorix/cli/bin/academorix.mjs check queries (pnpm academorix check queries;
// pnpm academorix test check runs the self-test; the services lint runs it in CI).
//
// In services/**/api*.ts (and, after the unit-standard move, *.action.ts and *.query.ts) every query runs on the `em` that withTenant / withScope hands its
// callback. `orm.em` (the global manager: no tenant setting, no transaction) is a failure, unless
// the line or one of the two lines above carries `guard-queries: global <reason>` — reserved for
// tables that are global by design (known_tenants, a cron index).
//
// Rule 2 (ACA-683 #8d d6), every non-test services file: no JS array bound into raw SQL (see
// `arrayParamProblems` below; ARRAY_PARAM_ALLOW holds the known exceptions with their reasons).
//
// Rule 3 (ACA-3001), every non-test services file: no local copy of the Postgres array literal
// builder. `pgArrayLiteral` / `pgIntArrayLiteral` from @academorix/db quote and escape each element;
// the ~35 local copies they replaced mostly joined values unquoted (see `arrayLiteralCopies`).
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../../../../../..", import.meta.url));

const DIRECT = /\borm\s*\.\s*em\b/g;
// A service file that declares an endpoint, whatever it is called (used by --report-uncovered only).
const DECLARES_ENDPOINT =
  /(?:^|\n)\s*(?:export\s+)?(?:const|let)\s+\w+\s*=\s*api(?:\.(?:raw|streamIn|streamOut|streamInOut))?\s*(?:<[^(]*>)?\s*\(/;
/**
 * The fewest endpoint files the guard may cover. It is the number covered when the floor was last set
 * (30 Nov 2026, 657 `*.action.ts`, `*.query.ts` and `api*.ts` files after the kind suffix; it was 63 `api*.ts` files on 17 Nov);
 * a rename that drops endpoint files out of the name patterns below makes the count fall under it and fails the run
 * instead of letting the guard pass on less.
 */
export const MIN_COVERED_FILES = 650;
const ALLOW = /guard-queries:\s*global\s+\S/;
/** A file that may call `em.execute` / `connection.execute` (rule 2 reads only these). */
const RAW_SQL_CALL = /\.execute\s*[<(]/;

/** 1-based line numbers of direct queries in one source file (empty when the file is clean). */
export function directQueries(source) {
  const lines = source.split("\n");
  const hits = new Set();
  for (const m of source.matchAll(DIRECT)) {
    const i = source.slice(0, m.index).split("\n").length - 1;
    if (/^\s*(\/\/|\*)/.test(lines[i])) continue;
    if (lines.slice(Math.max(0, i - 2), i + 1).some((l) => ALLOW.test(l))) continue;
    hits.add(i + 1);
  }
  return [...hits];
}

/** Whether a path (relative to services/) is an endpoint file the guard covers. */
export function isEndpointFile(name) {
  return /(^|\/)(api[\w-]*|[\w-]+\.(action|query))\.ts$/.test(name) && !name.endsWith(".test.ts");
}

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

// ---------------------------------------------------------------------------------------------
// Rule 2, `array-param-into-raw-sql` (ACA-683 #8d d6; the any-array scan's spec, 1 Dec 2026).
//
// MikroORM 7.2.10 `em.execute(sql, params)` inlines its params, and a JS array param is written as
// a comma list ('a', 'b'). In `ANY(?::text[])` one element answers 22P02 (malformed array literal),
// two or more 42601 (syntax error) and an empty array a syntax error: it never works, and never
// reads "the first id only". So, in every services/**/*.ts that is not a test, with the TypeScript
// type checker:
//   - an `.execute(sql, [...])` param (on an EntityManager or a Connection) whose type is an array
//     or a tuple fails: bind `pgArrayLiteral(xs)` and cast `?::<type>[]`. The one exception is a
//     placeholder directly inside `IN (?)`, where the comma list is what SQL wants;
//   - `ANY(?)` / `ALL(?)` without a `::<type>[]` cast fails;
//   - a JS array interpolated into the SQL text as `ANY(${xs})` fails.
// ARRAY_PARAM_ALLOW lists the known exceptions (file + enclosing function), each with its reason.
// ---------------------------------------------------------------------------------------------

/** TypeScript, from the services workspace (the compiler its tsc runs). */
export function loadTypeScript() {
  return createRequire(join(REPO, "services/package.json"))("typescript");
}

/**
 * Known exceptions, by file (repo-relative) and enclosing function, each with its reason. An entry
 * that no longer matches anything is reported (a warning, never a failure) so it can be removed.
 */
export const ARRAY_PARAM_ALLOW = [
  // Empty: the scan's three hits are fixed (matchesOf in #8d d6; notice-holds sourcesBySha and
  // api-connect connectPayoutPayments in fix/any-array-live-2026-12-01, merged before d6). A new
  // entry is { file: "services/…/x.ts", fn: "<enclosing function>", reason: "<why, and when it goes>" }.
];

/**
 * The fewest raw SQL calls the rule must check: the count when it was written (1 Dec 2026, 2 386
 * calls in 535 files) minus some room. Types that stop resolving (a moved tsconfig, an ORM rename) make the count
 * fall under it and fail the run instead of letting the rule pass on nothing.
 */
export const MIN_EXECUTE_CALLS = 2100;

const RECEIVER = /EntityManager|Connection|Transaction/;
/** An interpolation whose text is not a constant: placeholder numbering after it is unknown. */
const UNKNOWN = "\u0001";
const BARE_ANY = /\b(ANY|ALL)\s*\(\s*\?\s*\)/gi;

/** Whether a type is (or, in a union or intersection, may be) a JS array or tuple. */
function isArrayish(ts, checker, type) {
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return false;
  if (type.isUnion() || type.isIntersection())
    return type.types.some((t) => isArrayish(ts, checker, t));
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const c = checker.getBaseConstraintOfType(type);
    return c !== undefined && c !== type && isArrayish(ts, checker, c);
  }
  return checker.isArrayType(type) || checker.isTupleType(type);
}

/** The element types of an array or tuple type (empty for anything else). */
function elementTypes(checker, type) {
  if (checker.isArrayType(type) || checker.isTupleType(type)) return checker.getTypeArguments(type);
  return [];
}

function isStringLike(ts, type) {
  if (type.isUnion()) return type.types.every((t) => isStringLike(ts, t));
  return (type.flags & ts.TypeFlags.StringLike) !== 0;
}

/** The value of a string constant (a literal type, or a `const` whose initializer is SQL text). */
function constString(ts, checker, expr, depth) {
  if (depth > 4) return null;
  const t = checker.getTypeAtLocation(expr);
  if (t.isStringLiteral()) return t.value;
  if (t.isNumberLiteral()) return String(t.value);
  if (!ts.isIdentifier(expr)) return null;
  let sym = checker.getSymbolAtLocation(expr);
  if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
  const decl = sym?.valueDeclaration;
  if (
    !decl ||
    !ts.isVariableDeclaration(decl) ||
    !decl.initializer ||
    !(ts.getCombinedNodeFlags(decl) & ts.NodeFlags.Const)
  )
    return null;
  const r = sqlOf(ts, checker, decl.initializer, null, depth + 1);
  return r.exact ? r.text : null;
}

/**
 * The SQL text of an expression, with each interpolation that is not a constant as UNKNOWN.
 * `onInterpolation(textBefore, expr)` sees every interpolation of a template.
 */
function sqlOf(ts, checker, node, onInterpolation, depth = 0) {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) node = node.expression;
  if (ts.isStringLiteralLike(node)) return { text: node.text, exact: true };
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    let exact = true;
    for (const span of node.templateSpans) {
      onInterpolation?.(text, span.expression);
      const inner = constString(ts, checker, span.expression, depth);
      if (inner === null) {
        text += UNKNOWN;
        exact = false;
      } else text += inner;
      text += span.literal.text;
    }
    return { text, exact };
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const l = sqlOf(ts, checker, node.left, onInterpolation, depth);
    const r = sqlOf(ts, checker, node.right, onInterpolation, depth);
    return { text: l.text + r.text, exact: l.exact && r.exact };
  }
  const c = constString(ts, checker, node, depth);
  return c === null ? { text: UNKNOWN, exact: false } : { text: c, exact: true };
}

/**
 * The `?` placeholders of SQL text, in order (`??` and `\?` are not placeholders), each with
 * whether it sits directly inside `IN (?)`. `reliable` is how many of them are numbered for sure:
 * all of them, or those before the first interpolation of unknown text.
 */
export function placeholders(sql) {
  const list = [];
  let reliable = -1;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === UNKNOWN && reliable < 0) reliable = list.length;
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch !== "?") continue;
    if (sql[i + 1] === "?") {
      i++;
      continue;
    }
    list.push({
      inList: /\bIN\s*\(\s*$/i.test(sql.slice(0, i)) && /^\s*\)/.test(sql.slice(i + 1)),
    });
  }
  return { list, reliable: reliable < 0 ? list.length : reliable };
}

/**
 * The name of the function that holds a node: the nearest named function or method, or the
 * module-level const it is assigned to (`export const listX = api(…, async () => …)`); local
 * variables inside a function are skipped.
 */
function enclosingName(ts, node) {
  const insideFunction = (n) => {
    for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return true;
    return false;
  };
  for (let n = node.parent; n; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name)
      return n.name.getText();
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && !insideFunction(n))
      return n.name.text;
  }
  return "";
}

function isSqlReceiver(ts, checker, expr) {
  const t = checker.getTypeAtLocation(expr);
  // Unresolved: still checked when the first argument is SQL text.
  if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return true;
  const parts = t.isUnion() || t.isIntersection() ? t.types : [t];
  return (
    parts.some((p) => RECEIVER.test((p.aliasSymbol ?? p.getSymbol())?.getName() ?? "")) ||
    RECEIVER.test(checker.typeToString(t))
  );
}

/**
 * The `array-param-into-raw-sql` problems of one source file, and how many raw SQL calls it holds.
 * Each problem: { line, fn (enclosing function), message }.
 */
export function arrayParamProblems(ts, checker, sf) {
  const problems = [];
  let calls = 0;
  const report = (node, message) =>
    problems.push({
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      fn: enclosingName(ts, node),
      message,
    });
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "execute" &&
      node.arguments.length >= 1 &&
      isStringLike(ts, checker.getTypeAtLocation(node.arguments[0])) &&
      isSqlReceiver(ts, checker, node.expression.expression)
    ) {
      calls++;
      const [sqlArg, params] = node.arguments;
      const { text } = sqlOf(ts, checker, sqlArg, (before, expr) => {
        if (
          /\b(ANY|ALL)\s*\(\s*$/i.test(before) &&
          isArrayish(ts, checker, checker.getTypeAtLocation(expr))
        )
          report(expr, "a JS array interpolated into ANY(${…})");
      });
      for (const m of text.matchAll(BARE_ANY))
        report(sqlArg, `${m[1].toUpperCase()}(?) without a ::<type>[] cast`);
      if (params) checkParams(ts, checker, params, placeholders(text), report);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { problems, calls };
}

function checkParams(ts, checker, params, ph, report) {
  const msg = "a JS array or tuple bound as a param";
  if (!ts.isArrayLiteralExpression(params)) {
    // A params variable: its element types.
    if (
      elementTypes(checker, checker.getTypeAtLocation(params)).some((e) =>
        isArrayish(ts, checker, e),
      )
    )
      report(params, msg);
    return;
  }
  let index = 0;
  let mapped = true;
  for (const el of params.elements) {
    if (ts.isSpreadElement(el)) {
      if (
        elementTypes(checker, checker.getTypeAtLocation(el.expression)).some((e) =>
          isArrayish(ts, checker, e),
        )
      )
        report(el, `${msg} (through a spread)`);
      // Positions after a spread are unknown.
      mapped = false;
      continue;
    }
    if (isArrayish(ts, checker, checker.getTypeAtLocation(el))) {
      const p = mapped && index < ph.reliable ? ph.list[index] : undefined;
      if (!p?.inList) report(el, msg);
    }
    index++;
  }
}

// ---------------------------------------------------------------------------------------------
// Rule 3, `local-array-literal-copy` (ACA-3001).
//
// A function whose whole result is a template shaped like a Postgres array literal,
// `{${xs.join(",")}}` (with or without a `.map(…)` before the join), is a local copy of the shared
// builder: it fails, and the fix is `pgArrayLiteral(xs)` from @academorix/db (escaped, never
// stripped). A helper that maps its input first and then calls `pgArrayLiteral` is fine. A function
// that builds something else of that shape (a JSON object, say) carries
// `guard-queries: not-array <reason>` on its line or one of the two lines above.
// ---------------------------------------------------------------------------------------------

const NOT_ARRAY = /guard-queries:\s*not-array\s+\S/;

/** Whether a node is the template `{${<expr>.join(",")}}`. */
function isArrayLiteralTemplate(ts, node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)))
    node = node.expression;
  if (!node || !ts.isTemplateExpression(node) || node.templateSpans.length !== 1) return false;
  const [span] = node.templateSpans;
  if (node.head.text !== "{" || span.literal.text !== "}") return false;
  const e = span.expression;
  return (
    ts.isCallExpression(e) &&
    ts.isPropertyAccessExpression(e.expression) &&
    e.expression.name.text === "join" &&
    e.arguments.length === 1 &&
    ts.isStringLiteralLike(e.arguments[0]) &&
    e.arguments[0].text === ","
  );
}

/** The single result expression of a function (its expression body, or a lone `return`). */
function resultOf(ts, fn) {
  if (!fn.body) return undefined;
  if (!ts.isBlock(fn.body)) return fn.body;
  const [only, ...rest] = fn.body.statements;
  return only && !rest.length && ts.isReturnStatement(only) ? only.expression : undefined;
}

/**
 * The `local-array-literal-copy` problems of one source file: each function whose whole result is a
 * `{${….join(",")}}` template. Each problem: { line, fn (the function's name), message }.
 */
export function arrayLiteralCopies(ts, sf) {
  const lines = sf.text.split("\n");
  const problems = [];
  const visit = (node) => {
    if (
      (ts.isArrowFunction(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isMethodDeclaration(node)) &&
      isArrayLiteralTemplate(ts, resultOf(ts, node))
    ) {
      const holder = ts.isVariableDeclaration(node.parent) ? node.parent : node;
      const i = sf.getLineAndCharacterOfPosition(holder.getStart(sf)).line;
      if (!lines.slice(Math.max(0, i - 2), i + 1).some((l) => NOT_ARRAY.test(l)))
        problems.push({
          line: i + 1,
          fn: holder.name && ts.isIdentifier(holder.name) ? holder.name.text : "",
          message: "a local Postgres array literal builder",
        });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return problems;
}

/** A program over services files, with the services compiler options. */
export function servicesProgram(ts, rootNames) {
  const dir = join(REPO, "services");
  const cfg = ts.readConfigFile(join(dir, "tsconfig.json"), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(cfg.config, ts.sys, dir);
  return ts.createProgram({ rootNames, options: { ...options, noEmit: true } });
}

/**
 * Drops the problems an ARRAY_PARAM_ALLOW entry covers (same file, same enclosing function);
 * returns the rest and the entries that matched nothing.
 */
export function applyAllow(problems, allow = ARRAY_PARAM_ALLOW) {
  const used = new Set();
  const kept = problems.filter((p) => {
    const i = allow.findIndex((a) => a.file === p.file && a.fn === p.fn);
    if (i < 0) return true;
    used.add(i);
    return false;
  });
  return { kept, unused: allow.filter((_, i) => !used.has(i)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../../../../../../services", import.meta.url));
  const report = process.argv.includes("--report-uncovered");
  const problems = [];
  const uncovered = [];
  const sqlFiles = [];
  const joinFiles = [];
  let covered = 0;
  for (const file of walk(root)) {
    const rel = relative(root, file);
    if (
      !rel.endsWith(".ts") ||
      rel.endsWith(".test.ts") ||
      /(^|\/)(encore\.gen|migrations)\//.test(rel)
    )
      continue;
    const source = readFileSync(file, "utf8");
    if (RAW_SQL_CALL.test(source)) sqlFiles.push(file);
    if (source.includes(".join(")) joinFiles.push([file, source]);
    if (!isEndpointFile(rel)) {
      if (report && DECLARES_ENDPOINT.test(source)) {
        const lines = directQueries(source);
        uncovered.push(`services/${rel}${lines.length ? `:${lines.join(",")}` : ""}`);
      }
      continue;
    }
    covered += 1;
    for (const line of directQueries(source))
      problems.push(
        `services/${rel}:${line}: query through orm.em — use the em from withTenant/withScope (or mark a global table with \`// guard-queries: global <reason>\`)`,
      );
  }
  if (report) {
    // Information, never a failure: endpoint-declaring files the name patterns do not cover; a `:line` suffix is an unmarked orm.em.
    console.log(
      `guard-queries: ${covered} endpoint files covered, ${uncovered.length} endpoint-declaring files not covered`,
    );
    console.log(uncovered.join("\n"));
    process.exit(0);
  }
  if (covered < MIN_COVERED_FILES) {
    console.error(
      `guard-queries: covers ${covered} endpoint files, fewer than the floor of ${MIN_COVERED_FILES}: a renamed endpoint file fell out of isEndpointFile() and is no longer checked`,
    );
    process.exit(1);
  }
  // Rule 2: one program over the files that call `.execute`, with the services compiler options.
  const ts = loadTypeScript();
  const program = servicesProgram(ts, sqlFiles);
  const checker = program.getTypeChecker();
  const found = [];
  let calls = 0;
  for (const file of sqlFiles) {
    const sf = program.getSourceFile(file);
    if (!sf) continue;
    const r = arrayParamProblems(ts, checker, sf);
    calls += r.calls;
    const rel = relative(REPO, file);
    for (const p of r.problems) found.push({ ...p, file: rel });
  }
  const { kept, unused } = applyAllow(found);
  for (const a of unused)
    console.warn(
      `guard-queries: ARRAY_PARAM_ALLOW entry ${a.file} ${a.fn} matches nothing now; remove it (${a.reason})`,
    );
  for (const p of kept)
    problems.push(
      `${p.file}:${p.line}: ${p.message} in raw SQL — MikroORM writes a JS array as 'a', 'b' (22P02 / 42601); bind pgArrayLiteral(xs) with ?::<type>[] (or list ${p.fn || "the function"} in ARRAY_PARAM_ALLOW with a reason)`,
    );
  // Rule 3: no local copy of the array literal builder (a syntax-only parse is enough).
  for (const [file, source] of joinFiles) {
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    for (const p of arrayLiteralCopies(ts, sf))
      problems.push(
        `${relative(REPO, file)}:${p.line}: ${p.message}${p.fn ? ` (${p.fn})` : ""} — import pgArrayLiteral (or pgIntArrayLiteral) from @academorix/db: it quotes and escapes every element (or mark a non-array builder with \`// guard-queries: not-array <reason>\`)`,
      );
  }
  if (calls < MIN_EXECUTE_CALLS) {
    console.error(
      `guard-queries: checked ${calls} raw SQL calls, fewer than the floor of ${MIN_EXECUTE_CALLS}: the types stopped resolving and the array rule checks nothing`,
    );
    process.exit(1);
  }
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(
    `guard-queries: no direct queries in ${covered} endpoint files; no JS array bound in ${calls} raw SQL calls (${sqlFiles.length} files); no local array literal builder`,
  );
}
