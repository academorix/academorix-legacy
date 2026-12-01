#!/usr/bin/env node
// Every module the clients can hide is refused by the server too (ACA-2583, ACA-2630).
//
// Every module is `server` (the shared gate on each of its endpoints), `own` (a gate of its own,
// called by each of its endpoints) or `none` (no endpoint of its own, with the reason and the gated
// modules that serve its screens). There is no fourth kind: the interim `on-everywhere` rule (CTO
// ruling D2 (b)) is retired by CTO ruling D2 (a), 28 Nov 2026 (ACA-2630).
//
//   pnpm academorix check module-gates               report; exit 1 on any error finding (--strict)
//   node packages/academorix/cli/bin/academorix.mjs check module-gates    report only
//   ... --format json                      the findings document (lib/findings.mjs)
//
// Reads (the TypeScript parser comes from the workspace install, `pnpm install`):
//   packages/academorix/api/src/core/flags.ts        the module keys, their defaults and whether config
//                                               takes a tenant override (MODULE_FLAGS and how
//                                               MODULE_FLAG_DEFINITIONS derives the overrides),
//                                               from the syntax tree, never the text
//   packages/academorix/api/src/core/flags.gates.ts  MODULE_SERVER_GATES: one row per module (Node 24
//                                               runs the TS module directly, type stripping)
//   services/**/*.ts                            the endpoints and the gate calls (tests excluded)
//
// Rules (check id "module-gates"; every finding is an error):
//   module-without-row      a module of MODULE_FLAGS has no row
//   row-without-module      a row names no module
//   row-invalid             a row has no known kind (`on-everywhere` included: retired), no path
//                           (server / own), or a malformed `calls` / `open`
//   core-invalid            a row's `core` (the gate answers the catalogue default, on, while
//                           config can't be read) is not one non-empty line, or names a module
//                           whose default is not on everywhere (`pilot: true`, staging not off)
//                           or whose flag config lets an operator switch off for one academy
//   none-invalid            a `none` row without a one-line `reason`, or whose `servedBy` is not
//                           a non-empty list of other modules that are `server` or `own`
//   overridable-without-gate  a `none` row for a module whose flag config takes a tenant or a
//                           user override: an operator switching it off for one academy would hide
//                           its screens while nothing on the server follows. Refuse the override
//                           (`tenantOverridable: false`) or give it endpoints and a gate
//   path-missing            a row's path (or `openPaths` entry) is not under services/
//   path-without-endpoints  a `server` / `own` path, or an `openPaths` entry, holds no exposed
//                           endpoint (a stale row)
//   endpoint-not-gated      an exposed endpoint in a `server` row's paths neither calls the gate
//                           for the key (a literal requireModule("<key>", …) /
//                           requireModuleForAcademy, or one of the row's `calls`) nor is listed in
//                           the row's `open`. Per endpoint, so a new endpoint or a new file under a
//                           listed directory is caught. An endpoint another `server` row gates,
//                           whose paths list the same file, is that module's. In an `openPaths`
//                           file every exposed endpoint must be named in `open`. In an `own`
//                           row's paths every exposed endpoint calls one of the row's `calls` (in
//                           its own text) or is named in the row's `open`, one by one too.
//   path-not-gated          a `server` path where no endpoint is gated for the key (every one
//                           open or another module's: the path is stale); an `own` path none of
//                           whose endpoints calls one of its `calls` (every one open)
//   helper-not-gated        a `server` row's `calls` names a function no service source defines
//                           with the gate call for the key in its body; an `own` row's `calls`
//                           names a function that is neither defined in its `reads` file nor
//                           defined anywhere with a call to one of the row's gated `calls`
//   open-without-reason     an `open` entry whose reason is not one non-empty line
//   open-unknown-endpoint   an `open` entry names no exposed endpoint of the row's paths or
//                           `openPaths`
//   open-but-gated          an `open` entry names an endpoint that calls the gate
//   flag-not-read           an `own` row's `reads` file does not read `moduleFlag({ key })`
//   path-has-endpoints      a `none` row's path holds an exposed endpoint
//   gate-call-unmapped      a gate call for a key sits outside every path of that key's row (a
//                           call inside a function the row lists in `calls` is mapped)
//   money-endpoint-unlisted an exposed endpoint under pay/commerce or pay/finance (MONEY_DIRS)
//                           whose file no `server` / `own` row lists (paths or openPaths) and that
//                           is not in the baseline (BASELINE_PATH: today's such endpoints,
//                           generated once by packages/academorix/cli/src/core/scripts/check/module-gates-baseline.script.mjs, CTO ruling
//                           6, 28 Nov 2026). A new money endpoint, or one in a new file, is gated
//                           or named open in a row, never silently ungated
//   money-baseline-stale    a baseline entry that names no such endpoint any more (removed, moved,
//                           or now in a row's file): the list only shrinks
//   money-baseline-invalid  the baseline file is missing or not the generator's shape
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { finding, report } from "../../check/functions/findings.function.mjs";
import { loadTypeScript } from "../../api/functions/handler-facts.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");

export const FLAGS_PATH = "packages/academorix/api/src/core/flags.ts";
export const GATES_PATH = "packages/academorix/api/src/core/flags.gates.ts";
export const SERVICES = "services";
/** The money directories whose every exposed endpoint is in a gated row or the baseline. */
export const MONEY_DIRS = ["pay/commerce", "pay/finance"];
/** Today's money endpoints outside every row, generated once (module-gates-baseline.mjs). */
export const BASELINE_PATH = ".generated/money-endpoints-baseline.json";
const CHECK = "module-gates";
const KINDS = ["server", "own", "none"];

let tsModule = null;
/** The repository's TypeScript parser (no type checker), loaded once: `pnpm install` provides it. */
const typescript = () => (tsModule ??= loadTypeScript(root));

/** `x as const`, `x satisfies T`, `(x)` and `x!` around an expression, peeled off. */
function unwrap(ts, node) {
  let n = node;
  while (
    n &&
    (ts.isAsExpression(n) ||
      ts.isSatisfiesExpression(n) ||
      ts.isParenthesizedExpression(n) ||
      ts.isNonNullExpression(n))
  )
    n = n.expression;
  return n;
}

/** A property's name as written (`a`, `"a"`), or null for a computed one. */
const propertyName = (ts, p) =>
  p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null;

/** The top-level `const <name> = …` declaration of a source file, and whether it is exported. */
function topLevelConst(ts, sf, name) {
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations)
      if (ts.isIdentifier(d.name) && d.name.text === name)
        return {
          decl: d,
          exported: (ts.getModifiers(st) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
        };
  }
  return null;
}

/**
 * Does MODULE_FLAG_DEFINITIONS derive each module's overrides the one way this check reads them:
 * an object literal inside it that says `tenantOverridable: <x>.tenantOverridable ?? true` and
 * `userOverridable: false`? Read from the syntax tree, so a comment or a string never counts.
 */
function generatorDerivesOverrides(ts, decl) {
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (ts.isObjectLiteralExpression(node)) {
      const props = new Map(
        node.properties
          .filter((p) => ts.isPropertyAssignment(p) && propertyName(ts, p))
          .map((p) => [propertyName(ts, p), unwrap(ts, p.initializer)]),
      );
      const tenant = props.get("tenantOverridable");
      const user = props.get("userOverridable");
      if (
        tenant &&
        ts.isBinaryExpression(tenant) &&
        tenant.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
        ts.isPropertyAccessExpression(unwrap(ts, tenant.left)) &&
        unwrap(ts, tenant.left).name.text === "tenantOverridable" &&
        unwrap(ts, tenant.right).kind === ts.SyntaxKind.TrueKeyword &&
        user &&
        user.kind === ts.SyntaxKind.FalseKeyword
      ) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(decl);
  return found;
}

/**
 * The modules of MODULE_FLAGS in flags.ts, as
 * [{ key, line, pilot, staging, tenantOverridable, userOverridable }], read from the TypeScript
 * syntax tree (CTO ruling 3, ACA-2583, 28 Nov 2026), never from the text: each property of the
 * object literal `export const MODULE_FLAGS = { … }` (through `as const` / `satisfies`) is a
 * module whose own property `pilot` must be the literal true or false, `staging` is false only when
 * the property says the literal `false`, and `tenantOverridable` is false only when the property
 * says the literal `false` (absent or `true` = config takes the override). The same words in a
 * note string or a comment are not a property, so they never count. `userOverridable` is false for
 * every module. Throws when the object is missing or empty, an entry is not an object literal, has
 * no literal `pilot`, or gives `staging` / `tenantOverridable` a value that is not a literal, or
 * when MODULE_FLAG_DEFINITIONS no longer derives the overrides that way.
 */
export function parseModules(text) {
  const ts = typescript();
  const sf = ts.createSourceFile(FLAGS_PATH, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const flags = topLevelConst(ts, sf, "MODULE_FLAGS");
  const object = flags?.exported ? unwrap(ts, flags.decl.initializer) : null;
  if (!object || !ts.isObjectLiteralExpression(object))
    throw new Error(`${FLAGS_PATH}: \`export const MODULE_FLAGS = {\` not found`);
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const modules = object.properties.map((prop) => {
    const key = ts.isPropertyAssignment(prop) ? propertyName(ts, prop) : null;
    const line = lineOf(prop);
    const entry = key ? unwrap(ts, prop.initializer) : null;
    if (!key || !entry || !ts.isObjectLiteralExpression(entry))
      throw new Error(`${FLAGS_PATH}:${line}: every MODULE_FLAGS entry is \`key: { … }\``);
    const fields = new Map();
    for (const p of entry.properties) {
      const name = ts.isPropertyAssignment(p) ? propertyName(ts, p) : null;
      if (!name)
        throw new Error(
          `${FLAGS_PATH}:${lineOf(p)}: module "${key}" has a field this check can't read`,
        );
      fields.set(name, unwrap(ts, p.initializer));
    }
    /** A field's literal boolean, `absent` when the entry has no such field. */
    const literal = (name, absent) => {
      const v = fields.get(name);
      if (v === undefined) return absent;
      if (v.kind === ts.SyntaxKind.TrueKeyword) return true;
      if (v.kind === ts.SyntaxKind.FalseKeyword) return false;
      throw new Error(`${FLAGS_PATH}:${line}: module "${key}" must say ${name}: true | false`);
    };
    if (!fields.has("pilot"))
      throw new Error(`${FLAGS_PATH}:${line}: module "${key}" has no pilot: true | false`);
    return {
      key,
      line,
      pilot: literal("pilot", null),
      staging: literal("staging", true),
      tenantOverridable: literal("tenantOverridable", true),
      userOverridable: false,
    };
  });
  if (!modules.length) throw new Error(`${FLAGS_PATH}: MODULE_FLAGS holds no module`);
  const generator = topLevelConst(ts, sf, "MODULE_FLAG_DEFINITIONS");
  if (!generator || !generatorDerivesOverrides(ts, generator.decl))
    throw new Error(
      `${FLAGS_PATH}: MODULE_FLAG_DEFINITIONS must say \`tenantOverridable: m.tenantOverridable ?? true,\` and \`userOverridable: false,\` (the overrides this check reads)`,
    );
  return modules;
}

/** Source text without comment lines (`//`, `/*`, ` *`), so a gate named in a comment never counts. */
export const codeOnly = (text) =>
  text
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
    .join("\n");

/**
 * The exposed endpoints declared in one source text: [{ name, line, body }]. `body` is the
 * declaration's own text, from `export const` to its closing `)` at column 0 (or up to the next
 * top-level `export`), so a helper defined between two endpoints is neither's.
 */
export function exposedEndpoints(text) {
  const out = [];
  const lines = text.split("\n");
  // `api(`, `api.raw(`, `api.streamInOut<A, B>(`, then line comments, then the options object.
  const re =
    /^export const (\w+)\s*=\s*api(?:\.\w+)?(?:<[^()]*?>)?\(\s*(?:\/\/[^\n]*\n\s*)*\{([^}]*)\}/gm;
  for (const m of text.matchAll(re)) {
    if (!/\bexpose:\s*true\b/.test(m[2])) continue;
    const line = text.slice(0, m.index).split("\n").length;
    out.push({ name: m[1], line, body: lines.slice(line - 1, blockEnd(lines, line)).join("\n") });
  }
  return out;
}

/**
 * The end (exclusive, 0-based) of the top-level block that starts on 1-based line `line`: the
 * first later line that only closes it at column 0 (`);`, `}`, `};`; a `): Promise<T> {` line of
 * a long signature is not one), or the line before the next top-level declaration.
 */
function blockEnd(lines, line) {
  for (let i = line; i < lines.length; i += 1) {
    if (/^[)}][)};,]*\s*$/.test(lines[i])) return i + 1;
    if (/^(export |const |let |function |async function |class |interface |type )/.test(lines[i]))
      return i;
  }
  return lines.length;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The shared gate's calls in one source text: [{ key, line }]. The money gate's
 * `.requirePaymentsOrDesk(` (payments, or the desk's two order reads) counts as `payments`. Lines
 * are the text's own (comment lines are blanked, not dropped).
 */
export function gateCalls(text) {
  const out = [];
  const code = blankComments(text);
  const at = (m) => code.slice(0, m.index).split("\n").length;
  for (const m of code.matchAll(/\brequireModule(?:ForAcademy)?\(\s*"([A-Za-z]\w*)"/g))
    out.push({ key: m[1], line: at(m) });
  for (const m of code.matchAll(/\.requirePaymentsOrDesk\(/g))
    out.push({ key: "payments", line: at(m) });
  return out.sort((x, y) => x.line - y.line);
}

/** Source text with comment lines (`//`, `/*`, ` *`) emptied, so line numbers still hold. */
const blankComments = (text) =>
  text
    .split("\n")
    .map((l) => (/^\s*(\/\/|\/\*|\*)/.test(l) ? "" : l))
    .join("\n");

/**
 * The top-level definitions of the function `fn` in one source text (`function fn(`,
 * `async function fn(`, `const fn =`, exported or not): [{ line, end, text }], `end` the last
 * line (1-based, inclusive).
 */
export function definitions(text, fn) {
  const lines = text.split("\n");
  const head = new RegExp(
    `^(?:export\\s+)?(?:(?:async\\s+)?function\\s+${escape(fn)}\\b|const\\s+${escape(fn)}\\s*[=:])`,
  );
  const out = [];
  lines.forEach((l, i) => {
    if (!head.test(l)) return;
    const end = blockEnd(lines, i + 1);
    out.push({ line: i + 1, end, text: lines.slice(i, end).join("\n") });
  });
  return out;
}

/** Does the source text import `fn` by name (`import { …, fn, … } from`)? */
const importsName = (text, fn) =>
  new RegExp(`\\bimport\\s*\\{[^}]*\\b${escape(fn)}\\b[^}]*\\}\\s*from`).test(text);

/** Does the source text call `fn(` (a call, not its own declaration)? */
export const callsFunction = (text, fn) =>
  new RegExp(`(?<!function\\s+)\\b${escape(fn)}\\(`).test(codeOnly(text));

/** Does the source text read the module flag `key` (`moduleFlag({ key: "<key>" }`)? */
export const readsFlag = (text, key) =>
  new RegExp(`moduleFlag\\(\\s*\\{\\s*key:\\s*"${escape(key)}"`).test(codeOnly(text));

/** Is the file `file` (services-relative, `/` separators) inside the row path `path`? */
export const within = (file, path) => file === path || file.startsWith(`${path}/`);

/** Is `v` a plain object (not null, not an array)? */
const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** A `server` row's `open` entries as [name, reason] (an absent `open` is none). */
const openEntries = (row) => (isObject(row.open) ? Object.entries(row.open) : []);

/** A `server` row's well-formed `openPaths` (strings outside its `paths`; an absent one is none). */
const openPathsOf = (row, paths) =>
  Array.isArray(row.openPaths)
    ? row.openPaths.filter((p) => typeof p === "string" && !paths.includes(p))
    : [];

/**
 * Which endpoints of which files each `server` row gates: `gatedAs(key, file, endpoint)` is true
 * when the endpoint's own text calls the gate for `key`, or calls a function of the row's `calls`
 * that is defined with that gate call in its body (in the same file, or imported by name from
 * any service source that defines it so). `helperGated(key, fn)` says whether any service source
 * defines `fn` with the gate call for `key`.
 */
function gateIndex(gates, files) {
  const defs = new Map(); // `${key}\u0000${fn}` -> Set of files defining fn with the key's gate
  const definedIn = new Map(); // fn -> Set of files defining fn at all
  for (const [key, row] of Object.entries(gates)) {
    if (!row || row.gate !== "server" || !Array.isArray(row.calls)) continue;
    for (const fn of row.calls) {
      if (typeof fn !== "string") continue;
      const id = `${key}\u0000${fn}`;
      if (!defs.has(id)) defs.set(id, new Set());
      for (const f of files)
        for (const d of definitions(f.text, fn)) {
          if (!definedIn.has(fn)) definedIn.set(fn, new Set());
          definedIn.get(fn).add(f.path);
          if (gateCalls(d.text).some((c) => c.key === key)) defs.get(id).add(f.path);
        }
    }
  }
  const helperGated = (key, fn) => (defs.get(`${key}\u0000${fn}`)?.size ?? 0) > 0;
  const viaHelper = (key, file, body) => {
    const row = gates[key];
    if (!row || row.gate !== "server" || !Array.isArray(row.calls)) return false;
    return row.calls.some((fn) => {
      if (typeof fn !== "string" || !callsFunction(body, fn)) return false;
      const gatedIn = defs.get(`${key}\u0000${fn}`) ?? new Set();
      if (definedIn.get(fn)?.has(file.path)) return gatedIn.has(file.path);
      return gatedIn.size > 0 && importsName(file.text, fn);
    });
  };
  const gatedAs = (key, file, e) =>
    gateCalls(e.body).some((c) => c.key === key) || viaHelper(key, file, e.body);
  /** Is the line `line` of `file` inside a definition of one of the row's `calls`? */
  const inHelper = (key, file, line) => {
    const row = gates[key];
    if (!row || row.gate !== "server" || !Array.isArray(row.calls)) return false;
    return row.calls.some(
      (fn) =>
        typeof fn === "string" &&
        definitions(file.text, fn).some((d) => line >= d.line && line <= d.end),
    );
  };
  return { gatedAs, helperGated, inHelper };
}

/**
 * The functions of an `own` row's `calls` that pass the module's own gate: each one defined in the
 * row's `reads` file (the file that reads the flag), then, until nothing changes, each one defined
 * anywhere in the services with a call to one already found in its body (a service's
 * `threadFlag()` that starts with `gatedCaller()`).
 */
export function ownGatedCalls(row, files) {
  const calls = Array.isArray(row.calls) ? row.calls.filter(isIdentifier) : [];
  const reads = files.find((f) => f.path === row.reads);
  const gated = new Set(calls.filter((fn) => reads && definitions(reads.text, fn).length > 0));
  let grew = true;
  while (grew) {
    grew = false;
    for (const fn of calls) {
      if (gated.has(fn)) continue;
      const passes = files.some((f) =>
        definitions(f.text, fn).some((d) => [...gated].some((g) => callsFunction(d.text, g))),
      );
      if (passes) {
        gated.add(fn);
        grew = true;
      }
    }
  }
  return gated;
}

/** Is `v` one non-empty line of text? */
const oneLine = (v) => typeof v === "string" && v.trim().length > 0 && !/\n/.test(v);

/**
 * The findings. `modules` from parseModules, `gates` = MODULE_SERVER_GATES, `files` = every
 * non-test service source as [{ path, text }] (services-relative, `/` separators), `exists(path)`
 * whether a row path is a file or directory under services/.
 */
/** `<services-relative file>#<endpoint>`: how the baseline names one endpoint. */
export const endpointId = (file, name) => `${file}#${name}`;

/** The files of `files` some `server` or `own` row lists, in its paths or its openPaths. */
function rowFiles(gates, files) {
  const listed = [];
  for (const row of Object.values(gates)) {
    if (!row || (row.gate !== "server" && row.gate !== "own")) continue;
    for (const p of [
      ...(Array.isArray(row.paths) ? row.paths : []),
      ...(row.gate === "server" && Array.isArray(row.openPaths) ? row.openPaths : []),
    ])
      if (typeof p === "string") listed.push(p);
  }
  return new Set(files.filter((f) => listed.some((p) => within(f.path, p))).map((f) => f.path));
}

/**
 * The exposed endpoints of MONEY_DIRS that no row covers, as sorted `endpointId`s: what the
 * baseline holds on the day it is generated, and what the check compares it with.
 */
export function moneyEndpointsOutsideRows({ gates, files }) {
  const covered = rowFiles(gates, files);
  return files
    .filter((f) => MONEY_DIRS.some((d) => within(f.path, d)) && !covered.has(f.path))
    .flatMap((f) => exposedEndpoints(f.text).map((e) => endpointId(f.path, e.name)))
    .sort();
}

/** The baseline's entries, or null when the document is not the generator's shape. */
export function baselineEntries(doc) {
  if (!isObject(doc) || !Array.isArray(doc.endpoints)) return null;
  if (
    !doc.endpoints.every(
      (e) => typeof e === "string" && /^pay\/(commerce|finance)\/.+\.ts#\w+$/.test(e),
    )
  )
    return null;
  return doc.endpoints;
}

/** money-endpoint-unlisted / money-baseline-stale / money-baseline-invalid (CTO ruling 6). */
function checkMoneyBaseline({ gates, files, baseline, add }) {
  const entries = baselineEntries(baseline);
  if (!entries) {
    add(
      "money-baseline-invalid",
      `${BASELINE_PATH} is missing or is not { endpoints: ["pay/<dir>/<file>.ts#<endpoint>", …] }.`,
      "Restore it from git; it is generated once (packages/academorix/cli/src/core/scripts/check/module-gates-baseline.script.mjs) and only shrinks.",
      BASELINE_PATH,
    );
    return;
  }
  const listed = new Set(entries);
  const outside = moneyEndpointsOutsideRows({ gates, files });
  const now = new Set(outside);
  const byId = new Map();
  for (const f of files)
    if (MONEY_DIRS.some((d) => within(f.path, d)))
      for (const e of exposedEndpoints(f.text)) byId.set(endpointId(f.path, e.name), e.line);
  for (const id of outside)
    if (!listed.has(id)) {
      const [file, name] = id.split("#");
      add(
        "money-endpoint-unlisted",
        `services/${file} exposes \`${name}\`, a money endpoint no module row covers and the baseline does not list: nothing says whether it is gated.`,
        "Gate it with requireModule(\"<key>\", …) and list its file in that module's row, or name it in a row's `open` (openPaths) with a one-line reason. The baseline is not extended.",
        `${SERVICES}/${file}`,
        byId.get(id) ?? null,
      );
    }
  for (const id of entries)
    if (!now.has(id))
      add(
        "money-baseline-stale",
        `${BASELINE_PATH} lists \`${id}\`, which is no longer an exposed money endpoint outside every row (removed, moved, or now in a row's file).`,
        "Remove the entry: the baseline only shrinks.",
        BASELINE_PATH,
      );
}

export function checkModuleGates({ modules, gates, files, exists, baseline }) {
  const out = [];
  const add = (rule, message, fix, path = GATES_PATH, line = null) =>
    out.push(finding({ check: CHECK, rule, severity: "error", path, line, message, fix }));
  const byKey = new Map(modules.map((m) => [m.key, m]));
  const filesIn = (path) => files.filter((f) => within(f.path, path));
  const index = gateIndex(gates, files);
  /** Another `server` module that gates this endpoint and whose row lists a path holding the file. */
  const ownedElsewhere = (key, file, e) =>
    Object.entries(gates).some(
      ([other, row]) =>
        other !== key &&
        row?.gate === "server" &&
        Array.isArray(row.paths) &&
        row.paths.some((p) => within(file.path, p)) &&
        index.gatedAs(other, file, e),
    );

  for (const m of modules)
    if (!Object.hasOwn(gates, m.key))
      add(
        "module-without-row",
        `Module \`${m.key}\` has no row in MODULE_SERVER_GATES, so nothing says where the server refuses it.`,
        "Add its row: the paths that gate it (server / own), or why it has no endpoint (none).",
        FLAGS_PATH,
        m.line,
      );

  for (const [key, row] of Object.entries(gates)) {
    const m = byKey.get(key);
    if (!m) {
      add(
        "row-without-module",
        `MODULE_SERVER_GATES has a row for \`${key}\`, which is not a module of MODULE_FLAGS.`,
        "Remove the row, or add the module to MODULE_FLAGS.",
      );
      continue;
    }
    if (!row || !KINDS.includes(row.gate)) {
      add(
        "row-invalid",
        row?.gate === "on-everywhere"
          ? `The row for \`${key}\` says on-everywhere, a kind retired by CTO ruling D2 (a) (ACA-2630): every module is server, own or none.`
          : `The row for \`${key}\` has no known gate kind (${KINDS.join(", ")}).`,
        `Gate each of its endpoints with requireModule("${key}", …) and make the row \`server\`, or make it \`none\` if it has no endpoint of its own.`,
      );
      continue;
    }
    if (row.gate === "none") {
      const layers = [m.tenantOverridable && "tenant", m.userOverridable && "user"].filter(Boolean);
      if (layers.length)
        add(
          "overridable-without-gate",
          `Module \`${key}\` has no endpoint of its own (none) but config takes a ${layers.join(" and a ")} override for its flag: an operator switching it off for one academy hides its screens while nothing on the server follows.`,
          `Refuse the override (\`tenantOverridable: false\` on its MODULE_FLAGS entry), or give it its endpoints, gate them with requireModule("${key}", …) and make the row \`server\`.`,
          FLAGS_PATH,
          m.line,
        );
      if (!oneLine(row.reason))
        add(
          "none-invalid",
          `The row for \`${key}\` (none) has no one-line \`reason\` saying why the module has no endpoint of its own.`,
          "Say it in one line.",
        );
      const served = Array.isArray(row.servedBy) ? row.servedBy : [];
      const badServer = served.filter(
        (s) => s === key || !["server", "own"].includes(gates[s]?.gate),
      );
      if (!served.length || badServer.length)
        add(
          "none-invalid",
          `The row for \`${key}\` (none) must name in \`servedBy\` the gated modules whose endpoints its screens read${badServer.length ? `; ${badServer.join(", ")} is not another server or own module` : ""}.`,
          "List the modules (each a `server` or `own` row) whose endpoints serve its screens.",
        );
    }
    if (row.core !== undefined) {
      if (row.gate !== "server")
        add(
          "core-invalid",
          `The row for \`${key}\` (${row.gate}) has a \`core\`: only the shared gate of a \`server\` row reads it.`,
          "Remove `core`.",
        );
      else {
        if (!oneLine(row.core))
          add(
            "core-invalid",
            `The row for \`${key}\` has a \`core\` that is not one line saying why a config outage must not close the module.`,
            "Say it in one line, or remove `core` (the gate then fails closed).",
          );
        else if (!m.pilot || !m.staging || m.tenantOverridable || m.userOverridable)
          add(
            "core-invalid",
            `The row for \`${key}\` is \`core\` (its gate answers the catalogue default while config can't be read), but the module ${!m.pilot || !m.staging ? "ships off somewhere" : "takes an academy override"}: the default would open what an operator or the environment closed.`,
            `Remove \`core\`, or make the module on everywhere (pilot: true, staging not off) with \`tenantOverridable: false\`.`,
            FLAGS_PATH,
            m.line,
          );
      }
    }
    const paths = Array.isArray(row.paths) ? row.paths : [];
    if (!paths.length && row.gate !== "none")
      add("row-invalid", `The row for \`${key}\` lists no path.`, "List the paths it covers.");
    if (row.gate === "own" && row.open !== undefined && !isObject(row.open))
      add(
        "row-invalid",
        `The row for \`${key}\` has an \`open\` that is not an object of endpoint name to reason.`,
        'Make it `{ endpointName: "why it stays open" }`.',
      );
    const ownCalls = row.gate === "own" ? ownGatedCalls(row, files) : new Set();
    const ownGated = (e) => [...ownCalls].some((fn) => callsFunction(e.body, fn));
    if (row.gate === "server") {
      if (row.calls !== undefined && !(Array.isArray(row.calls) && row.calls.every(isIdentifier)))
        add(
          "row-invalid",
          `The row for \`${key}\` has a \`calls\` that is not a list of function names.`,
          "List the functions that call the gate first, by name.",
        );
      if (row.open !== undefined && !isObject(row.open))
        add(
          "row-invalid",
          `The row for \`${key}\` has an \`open\` that is not an object of endpoint name to reason.`,
          'Make it `{ endpointName: "why it stays open" }`.',
        );
      if (
        row.openPaths !== undefined &&
        !(
          Array.isArray(row.openPaths) &&
          row.openPaths.every((p) => typeof p === "string" && !paths.includes(p))
        )
      )
        add(
          "row-invalid",
          `The row for \`${key}\` has an \`openPaths\` that is not a list of paths outside its \`paths\`.`,
          "List the files that hold only open-on-purpose endpoints, each once, outside `paths`.",
        );
    }
    /** Every exposed endpoint of the row's existing paths, as [{ file, e }]. */
    const all = [];
    for (const p of paths) {
      if (!exists(p)) {
        add(
          "path-missing",
          `services/${p} (module \`${key}\`) does not exist.`,
          "Fix the path in the row.",
        );
        continue;
      }
      const inPath = filesIn(p);
      const found = inPath.flatMap((file) => exposedEndpoints(file.text).map((e) => ({ file, e })));
      if (row.gate === "none") {
        if (found.length)
          add(
            "path-has-endpoints",
            `Module \`${key}\` is declared without endpoints (${row.reason}), but services/${p} exposes ${found.map((x) => x.e.name).join(", ")}.`,
            `Gate them with requireModule("${key}", …) and make the row \`server\`.`,
          );
        continue;
      }
      if (!found.length) {
        add(
          "path-without-endpoints",
          `services/${p} (module \`${key}\`) exposes no endpoint: the row is stale.`,
          "Remove the path from the row, or point it at the files that hold the module's endpoints.",
        );
        continue;
      }
      if (row.gate === "own") {
        // every endpoint, one by one (ACA-2630): one of the row's gated calls, or open on purpose
        const open = new Map(openEntries(row));
        const names = (row.calls ?? []).join(", ");
        let gatedHere = 0;
        for (const x of found) {
          all.push(x);
          if (ownGated(x.e)) gatedHere += 1;
          else if (!open.has(x.e.name))
            add(
              "endpoint-not-gated",
              `services/${x.file.path} exposes \`${x.e.name}\` in module \`${key}\`'s paths, and it neither calls one of its own gate's functions (${names}) nor is listed open on purpose: the server answers while the clients hide it.`,
              `Start it with one of ${names}, or list it in the row's \`open\` with a one-line reason.`,
              `${SERVICES}/${x.file.path}`,
              x.e.line,
            );
        }
        if (!gatedHere)
          add(
            "path-not-gated",
            `services/${p} exposes ${found.length} endpoint(s) of module \`${key}\` and none of them calls one of ${names}.`,
            `Start each exposed endpoint with one of ${names}.`,
          );
        continue;
      }
      // `server`: every endpoint, one by one
      const open = new Map(openEntries(row));
      let gatedHere = 0;
      let flagged = 0;
      for (const x of found) {
        all.push(x);
        if (index.gatedAs(key, x.file, x.e)) gatedHere += 1;
        else if (!open.has(x.e.name) && !ownedElsewhere(key, x.file, x.e)) {
          flagged += 1;
          add(
            "endpoint-not-gated",
            `services/${x.file.path} exposes \`${x.e.name}\` in module \`${key}\`'s paths, and it neither calls requireModule("${key}", …) nor is listed open on purpose: the server answers while the clients hide it.`,
            `Start it with \`await gate.requireModule("${key}", a.tenantID)\` right after tenantCaller() (or declare \`meta.module: "${key}"\`), or list it in the row's \`open\` with a one-line reason.`,
            `${SERVICES}/${x.file.path}`,
            x.e.line,
          );
        }
      }
      if (!gatedHere && !flagged)
        add(
          "path-not-gated",
          `services/${p} holds no endpoint gated as \`${key}\` (each is open on purpose or another module's): the path is stale.`,
          "Remove the path from the row.",
        );
    }
    if (row.gate === "server")
      for (const p of openPathsOf(row, paths)) {
        if (!exists(p)) {
          add(
            "path-missing",
            `services/${p} (module \`${key}\`, openPaths) does not exist.`,
            "Fix the path in the row.",
          );
          continue;
        }
        const found = filesIn(p).flatMap((file) =>
          exposedEndpoints(file.text).map((e) => ({ file, e })),
        );
        if (!found.length)
          add(
            "path-without-endpoints",
            `services/${p} (module \`${key}\`, openPaths) exposes no endpoint: the row is stale.`,
            "Remove the path from the row's openPaths.",
          );
        const open = new Map(openEntries(row));
        for (const x of found) {
          all.push(x);
          if (!open.has(x.e.name) && !index.gatedAs(key, x.file, x.e))
            add(
              "endpoint-not-gated",
              `services/${x.file.path} exposes \`${x.e.name}\` in module \`${key}\`'s openPaths, and it is not listed open on purpose: the server answers while the clients hide it.`,
              `List it in the row's \`open\` with a one-line reason, or gate it with \`await gate.requireModule("${key}", a.tenantID)\` and move its file to \`paths\`.`,
              `${SERVICES}/${x.file.path}`,
              x.e.line,
            );
        }
      }
    if (row.gate === "server") {
      for (const fn of Array.isArray(row.calls) ? row.calls.filter(isIdentifier) : [])
        if (!index.helperGated(key, fn))
          add(
            "helper-not-gated",
            `The row for \`${key}\` lists \`${fn}\` in calls, but no service source defines ${fn} with requireModule("${key}", …) in its body.`,
            `Call the gate for "${key}" first in ${fn}, or remove it from calls.`,
          );
      for (const [name, reason] of openEntries(row)) {
        if (typeof reason !== "string" || !reason.trim() || /\n/.test(reason))
          add(
            "open-without-reason",
            `The row for \`${key}\` lists \`${name}\` as open on purpose without a one-line reason.`,
            "Say in one line why the endpoint stays open while the module is off.",
          );
        const hits = all.filter((x) => x.e.name === name);
        if (!hits.length)
          add(
            "open-unknown-endpoint",
            `The row for \`${key}\` lists \`${name}\` as open on purpose, but no path of the row exposes an endpoint by that name.`,
            "Fix the name, or remove the entry.",
          );
        else if (hits.some((x) => index.gatedAs(key, x.file, x.e)))
          add(
            "open-but-gated",
            `The row for \`${key}\` lists \`${name}\` as open on purpose, but it calls the gate for \`${key}\`.`,
            "Remove the entry, or the gate call.",
          );
      }
    }
    if (row.gate === "own") {
      for (const fn of Array.isArray(row.calls) ? row.calls : [])
        if (!ownCalls.has(fn))
          add(
            "helper-not-gated",
            `The row for \`${key}\` lists \`${fn}\` in calls, but it is neither defined in services/${row.reads} nor defined with a call to one of the module's own gate functions.`,
            `Define ${fn} in the file that reads the flag, or start it with one of the row's gated calls; or remove it from calls.`,
          );
      for (const [name, reason] of openEntries(row)) {
        if (!oneLine(reason))
          add(
            "open-without-reason",
            `The row for \`${key}\` lists \`${name}\` as open on purpose without a one-line reason.`,
            "Say in one line why the endpoint stays open while the module is off.",
          );
        const hits = all.filter((x) => x.e.name === name);
        if (!hits.length)
          add(
            "open-unknown-endpoint",
            `The row for \`${key}\` lists \`${name}\` as open on purpose, but no path of the row exposes an endpoint by that name.`,
            "Fix the name, or remove the entry.",
          );
        else if (hits.some((x) => ownGated(x.e)))
          add(
            "open-but-gated",
            `The row for \`${key}\` lists \`${name}\` as open on purpose, but it calls the module's own gate.`,
            "Remove the entry, or the gate call.",
          );
      }
      const reads = files.find((f) => f.path === row.reads);
      if (!reads || !readsFlag(reads.text, key))
        add(
          "flag-not-read",
          `The row for \`${key}\` says services/${row.reads} reads the flag, but it does not read moduleFlag({ key: "${key}" }).`,
          "Point `reads` at the file that reads the flag.",
        );
    }
  }

  for (const f of files)
    for (const c of gateCalls(f.text)) {
      const row = gates[c.key];
      const paths = row && row.gate === "server" && Array.isArray(row.paths) ? row.paths : [];
      if (!paths.some((p) => within(f.path, p)) && !index.inHelper(c.key, f, c.line))
        add(
          "gate-call-unmapped",
          `services/${f.path} gates module \`${c.key}\`, but the module's row in MODULE_SERVER_GATES does not list this path.`,
          "Add the path to the module's `server` row (or, for a helper that calls the gate, its name to the row's `calls`).",
          `${SERVICES}/${f.path}`,
          c.line,
        );
    }
  checkMoneyBaseline({ gates, files, baseline, add });
  return out;
}

const isIdentifier = (v) => typeof v === "string" && /^[A-Za-z_$][\w$]*$/.test(v);

/** Every non-test TypeScript source under services/, as [{ path, text }]. */
export function readServiceFiles(repoRoot = root) {
  const base = join(repoRoot, SERVICES);
  const out = [];
  const skip = new Set(["node_modules", "encore.gen", ".encore", "dist", "migrations"]);
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name) || name.startsWith(".")) continue;
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (name.endsWith(".ts") && !/\.(test|spec)\.ts$/.test(name) && !name.endsWith(".d.ts"))
        out.push({ path: relative(base, p).split(sep).join("/"), text: readFileSync(p, "utf8") });
    }
  };
  walk(base);
  return out;
}

export const filesExist = (repoRoot = root) =>
  existsSync(join(repoRoot, FLAGS_PATH)) && existsSync(join(repoRoot, GATES_PATH));

/** The findings for the repository on disk. */
export async function checkFromDisk({ root: repoRoot = root } = {}) {
  const modules = parseModules(readFileSync(join(repoRoot, FLAGS_PATH), "utf8"));
  const { MODULE_SERVER_GATES: gates } = await import(
    pathToFileURL(join(repoRoot, GATES_PATH)).href
  );
  const baselineFile = join(repoRoot, BASELINE_PATH);
  let baseline = null;
  if (existsSync(baselineFile))
    try {
      baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
    } catch {
      baseline = null;
    }
  return checkModuleGates({
    modules,
    gates,
    files: readServiceFiles(repoRoot),
    exists: (p) => existsSync(join(repoRoot, SERVICES, p)),
    baseline,
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  try {
    process.exit(report(await checkFromDisk(), { argv }));
  } catch (error) {
    console.error(String(error.message));
    process.exit(1);
  }
}
