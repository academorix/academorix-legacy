// What the encore-gen declarations say about each endpoint, read as text with the TypeScript
// parser (nothing is run, nothing is type checked). Used by the action catalogue
// (tools/scripts/action-catalogue.mjs).
//
// Two formats exist (docs/plans/encore-declaration-format-2026-11.md, sections 1 to 3):
//
//   inline   one services/<g>/<n>/service.declaration.ts whose `defineService({...})` holds an
//            `endpoints` array of `defineAction({...})` / `defineQuery({...})` calls (today's
//            seven converted services). The endpoint's name is its `name` field and its HTTP
//            shape is `http: { method, path }`.
//   file     one `<kebab>.action.ts` / `<kebab>.query.ts` per endpoint, anywhere below the
//            service folder, with exactly one `export const <name> = defineAction({...})`
//            (or `defineQuery`). The name is the export identifier and the HTTP shape is
//            `endpoint: { method, path }`. The file belongs to the nearest ancestor folder that
//            holds a `service.declaration.ts`.
//
// Both formats are read to the same shape. Only literals are read (a string, a template without
// `${}`, a number, a boolean, null, an array, an object). A field that is not a literal is
// recorded in `problems` and left out; the catalogue then falls back to reading the handler.
//
// TODO(encore-gen): replace this file with `readService` from
// tools/scripts/lib/gen-service/read-service.mjs once the encore-gen lane publishes it. It
// returns the same model (`value.endpoints[]`) for both formats. Keep `declaredIndex` and the
// endpoint shape below as the adapter, so action-catalogue.mjs does not change.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

const SKIP_DIRS = new Set(["node_modules", "encore.gen", ".encore"]);
const KIND_OF = { defineAction: "action", defineQuery: "query" };
const SUFFIX_KIND = { ".action.ts": "action", ".query.ts": "query" };

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const UNREADABLE = Symbol("unreadable");

/** `a/b/c.ts` -> `a/b`; `c.ts` -> ``. */
const dirOf = (path) => {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
};

/** The kind a file name asks for, or null. A `*.test.ts` never matches: it ends in `.test.ts`. */
export function kindOfFileName(path) {
  for (const [suffix, kind] of Object.entries(SUFFIX_KIND)) if (path.endsWith(suffix)) return kind;
  return null;
}

/** Strip `x as T`, `x as const`, `x satisfies T`, `(x)` and `x!`. */
function unwrap(ts, node) {
  let n = node;
  while (
    n &&
    (ts.isAsExpression(n) ||
      ts.isParenthesizedExpression(n) ||
      ts.isNonNullExpression(n) ||
      (ts.isSatisfiesExpression?.(n) ?? false))
  )
    n = n.expression;
  return n;
}

/** The text of an object key, or null for a computed key. */
function keyName(ts, name) {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))
    return name.text;
  return null;
}

/**
 * Evaluate a literal. Returns the value, or UNREADABLE. Inside an object, a property that is not
 * a literal is left out and noted in `problems` (so a good `permission` survives a bad `meta.tool`);
 * inside an array one bad element makes the array unreadable, because a short list would mislead.
 */
function evaluate(ts, node, path, problems) {
  const n = unwrap(ts, node);
  if (!n) return UNREADABLE;
  if (ts.isStringLiteralLike(n)) return n.text;
  if (ts.isNumericLiteral(n)) return Number(n.text);
  if (n.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (n.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (n.kind === ts.SyntaxKind.NullKeyword) return null;
  if (
    ts.isPrefixUnaryExpression(n) &&
    n.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(n.operand)
  )
    return -Number(n.operand.text);
  if (ts.isArrayLiteralExpression(n)) {
    const out = [];
    for (let i = 0; i < n.elements.length; i += 1) {
      const v = evaluate(ts, n.elements[i], `${path}[${i}]`, problems);
      if (v === UNREADABLE) return UNREADABLE;
      out.push(v);
    }
    return out;
  }
  if (ts.isObjectLiteralExpression(n)) {
    const out = {};
    for (const p of n.properties) {
      const key = ts.isPropertyAssignment(p) ? keyName(ts, p.name) : null;
      if (key === null) {
        problems.push(`${path} has a property that is not \`key: literal\``);
        continue;
      }
      const v = evaluate(ts, p.initializer, `${path}.${key}`, problems);
      if (v === UNREADABLE) {
        problems.push(`${path}.${key} is not a literal`);
        continue;
      }
      out[key] = v;
    }
    return out;
  }
  return UNREADABLE;
}

/** The object literal argument of `call` (first argument), or null. */
function objectArg(ts, call) {
  const arg = unwrap(ts, call.arguments[0]);
  return arg && ts.isObjectLiteralExpression(arg) ? arg : null;
}

/** The properties of an object literal as name -> initializer node (later keys win). */
function propertyNodes(ts, obj) {
  const map = new Map();
  for (const p of obj.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    const k = keyName(ts, p.name);
    if (k !== null) map.set(k, p.initializer);
  }
  return map;
}

const calleeName = (ts, call) => (ts.isIdentifier(call.expression) ? call.expression.text : null);

/** Every call to `names` anywhere in the file, in source order. */
function callsTo(ts, sf, names) {
  const out = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = calleeName(ts, node);
      if (callee && names.has(callee)) out.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

const lineOfNode = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

/**
 * Read one endpoint's `define*({...})` object into the shared shape. `format` is "inline" or
 * "file"; `name` is given for the file format (the export identifier) and read from the `name`
 * field for the inline one.
 */
function readEndpoint(ts, sf, { call, node = call, kind, format, name, file }) {
  const problems = [];
  const obj = objectArg(ts, call);
  const line = lineOfNode(sf, node);
  const out = {
    kind,
    name: name ?? null,
    format,
    file,
    line,
    method: null,
    path: null,
    doc: null,
    permission: null, // { member: boolean, keys: string[], scope }
    idempotency: null, // the op text, or null when none is declared
    audit: null, // the audit action, or null when none
    auditDeclared: false, // true when `audit` is written (`null` counts: "audits nothing")
    meta: null,
    problems,
  };
  if (!obj) {
    problems.push("the argument of define* is not an object literal");
    return out;
  }
  const props = propertyNodes(ts, obj);
  const get = (field) => {
    const valueNode = props.get(field);
    if (!valueNode) return UNREADABLE;
    const v = evaluate(ts, valueNode, field, problems);
    if (v === UNREADABLE) problems.push(`${field} is not a literal`);
    return v;
  };

  if (format === "inline") {
    const v = get("name");
    if (typeof v === "string") out.name = v;
  }
  const http = get(format === "inline" ? "http" : "endpoint");
  if (http !== UNREADABLE && http && typeof http === "object") {
    if (typeof http.method === "string") out.method = http.method;
    if (typeof http.path === "string") out.path = http.path;
  }
  const doc = get("doc");
  if (typeof doc === "string") out.doc = doc;

  const perm = get("permission");
  if (perm === "member") out.permission = { member: true, keys: [], scope: null };
  else if (perm && typeof perm === "object" && typeof perm.key === "string")
    out.permission = { member: false, keys: [perm.key], scope: perm.scope ?? null };
  else if (perm !== UNREADABLE) problems.push('permission is neither a key object nor "member"');

  if (kind === "action") {
    const idem = get("idempotency");
    if (idem && typeof idem === "object" && typeof idem.op === "string") out.idempotency = idem.op;
    else if (idem !== UNREADABLE) problems.push("idempotency has no `op` text");
    const audit = get("audit");
    if (audit === null) out.auditDeclared = true;
    else if (audit && typeof audit === "object" && typeof audit.action === "string") {
      out.auditDeclared = true;
      out.audit = audit.action;
    } else if (audit !== UNREADABLE) problems.push("audit is neither null nor an `action` object");
  }

  if (props.has("meta")) {
    const meta = evaluate(ts, props.get("meta"), "meta", problems);
    if (meta !== UNREADABLE && meta && typeof meta === "object") out.meta = meta;
    else problems.push("meta is not an object literal");
  }
  if (out.permission === null && !problems.some((p) => p.startsWith("permission")))
    problems.push("permission is missing");
  if (kind === "action" && !out.auditDeclared && !problems.some((p) => p.startsWith("audit")))
    problems.push("audit is missing (write `audit: null` for a write that audits nothing)");
  // A field the catalogue needs and that is not readable keeps the endpoint out of use.
  out.usable =
    out.name !== null && out.permission !== null && (kind !== "action" || out.auditDeclared);
  return out;
}

/** `export const declaration = defineService({...})`: the service-level object, or null. */
function findDefineService(ts, sf) {
  const calls = callsTo(ts, sf, new Set(["defineService"]));
  return calls.length ? calls[0] : null;
}

/**
 * Read every declaration out of `files`, a record of repository-relative posix path -> text
 * (only `service.declaration.ts`, `*.action.ts` and `*.query.ts` need be present).
 *
 * Returns `{ services }`, sorted by folder; each service is
 *   { name, dir, file, endpoints: [endpoint...], problems: [string...] }
 * and an endpoint is the shape of `readEndpoint` above.
 */
export function readDeclarationsFrom({ ts, files }) {
  const paths = Object.keys(files).sort(byCodePoint);
  const services = new Map(); // dir -> service
  const parse = (path) => ts.createSourceFile(path, files[path], ts.ScriptTarget.Latest, true);

  for (const path of paths) {
    if (posix.basename(path) !== "service.declaration.ts") continue;
    const sf = parse(path);
    const dir = dirOf(path);
    const service = {
      name: posix.basename(dir),
      dir,
      file: path,
      endpoints: [],
      problems: [],
    };
    services.set(dir, service);
    const call = findDefineService(ts, sf);
    const obj = call && objectArg(ts, call);
    if (!obj) {
      service.problems.push("no `defineService({...})` call with an object literal");
      continue;
    }
    const props = propertyNodes(ts, obj);
    const nameNode = props.get("name");
    const nameValue = nameNode ? evaluate(ts, nameNode, "name", service.problems) : UNREADABLE;
    if (typeof nameValue === "string") service.name = nameValue;
    const list = props.get("endpoints") && unwrap(ts, props.get("endpoints"));
    if (list && ts.isArrayLiteralExpression(list)) {
      for (const el of list.elements) {
        const e = unwrap(ts, el);
        const callee = e && ts.isCallExpression(e) ? calleeName(ts, e) : null;
        if (callee && callee in KIND_OF) {
          service.endpoints.push(
            readEndpoint(ts, sf, { call: e, kind: KIND_OF[callee], format: "inline", file: path }),
          );
          continue;
        }
        // The converted services write each endpoint as `{ kind: "action" | "query", name, ... }`.
        const literal = e && ts.isObjectLiteralExpression(e) ? e : null;
        const kindNode = literal && propertyNodes(ts, literal).get("kind");
        const kind = kindNode && ts.isStringLiteralLike(kindNode) ? kindNode.text : null;
        if (kind === "action" || kind === "query") {
          service.endpoints.push(
            readEndpoint(ts, sf, {
              call: { arguments: [literal] },
              node: e,
              kind,
              format: "inline",
              file: path,
            }),
          );
          continue;
        }
        service.problems.push(
          `line ${lineOfNode(sf, el)}: an element of endpoints is not defineAction/defineQuery or a { kind, ... } object`,
        );
      }
    }
  }

  // One file per endpoint: the nearest ancestor folder with a service.declaration.ts owns it.
  const owner = (path) => {
    let dir = dirOf(path);
    for (;;) {
      if (services.has(dir)) return services.get(dir);
      if (dir === "") return null;
      dir = dirOf(dir);
    }
  };
  for (const path of paths) {
    const suffixKind = kindOfFileName(path);
    if (!suffixKind) continue;
    const service = owner(path);
    if (!service) continue;
    const sf = parse(path);
    const calls = callsTo(ts, sf, new Set(Object.keys(KIND_OF)));
    const where = `${path}`;
    if (calls.length === 0) continue; // a hand-written endpoint file (`api(`): not a declaration
    if (calls.length > 1) {
      service.problems.push(`${where}: ${calls.length} define* calls in one file (one allowed)`);
      continue;
    }
    const call = calls[0];
    const kind = KIND_OF[calleeName(ts, call)];
    if (kind !== suffixKind) {
      service.problems.push(`${where}: ${calleeName(ts, call)} in a *.${suffixKind}.ts file`);
      continue;
    }
    // `export const <name> = define*({...})`
    const decl = call.parent;
    const stmt = decl?.parent?.parent;
    const exported =
      decl &&
      ts.isVariableDeclaration(decl) &&
      ts.isIdentifier(decl.name) &&
      stmt &&
      ts.isVariableStatement(stmt) &&
      (stmt.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) {
      service.problems.push(`${where}: the define* call is not \`export const <name> = ...\``);
      continue;
    }
    service.endpoints.push(
      readEndpoint(ts, sf, { call, kind, format: "file", name: decl.name.text, file: path }),
    );
  }

  const list = [...services.values()].sort((a, b) => byCodePoint(a.dir, b.dir));
  for (const s of list) {
    const formats = new Set(s.endpoints.map((e) => e.format));
    if (formats.size > 1)
      s.problems.push("inline endpoints and endpoint files are mixed in one service");
  }
  return { services: list };
}

/** Walk `repoRoot/services` and read every declaration file on disk. */
export function readDeclarations(repoRoot, ts) {
  const files = {};
  const start = join(repoRoot, "services");
  const walk = (abs, rel) => {
    if (!existsSync(abs)) return;
    const entries = readdirSync(abs, { withFileTypes: true }).sort((a, b) =>
      byCodePoint(a.name, b.name),
    );
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const a = join(abs, entry.name);
      const r = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(a, r);
      else if (
        entry.isFile() &&
        (entry.name === "service.declaration.ts" || kindOfFileName(entry.name))
      )
        files[r] = readFileSync(a, "utf8");
    }
  };
  walk(start, "services");
  return readDeclarationsFrom({ ts, files });
}

/**
 * `"<service>.<endpoint>"` -> endpoint, for the endpoints the catalogue can use. The first one
 * wins when a key is declared twice; the duplicate is returned in `duplicates`.
 */
export function declaredIndex(result) {
  const index = new Map();
  const duplicates = [];
  for (const service of result.services) {
    for (const endpoint of service.endpoints) {
      if (!endpoint.usable) continue;
      const key = `${service.name}.${endpoint.name}`;
      if (index.has(key)) duplicates.push(key);
      else index.set(key, { ...endpoint, service: service.name, dir: service.dir });
    }
  }
  return { index, duplicates };
}
