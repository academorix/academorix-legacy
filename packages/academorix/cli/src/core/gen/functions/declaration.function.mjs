// Reads and checks `service.declaration.ts`. The file is READ with the TypeScript parser and never
// run: only literals are accepted (strings, template literals without `${}`, numbers, booleans,
// null, arrays, objects), so a function, a variable or a call inside the declaration is a refusal
// (G8). Encore sees a harmless file with no resource in it.
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { finding } from "../../check/functions/findings.function.mjs";
import { ENTITIES_PATH, fixedHandFiles, places } from "./layout.function.mjs";
import {
  ACTION_KEYS,
  AFTER_COMMIT_KEYS,
  APP_KEY,
  MODULE_KEY,
  AUDIT_KEYS,
  BEFORE_KEYS,
  DATABASE_ACCESS,
  DURATION,
  ERASURE_KEYS,
  FINISH_KEYS,
  FORBIDDEN_REQUEST_FIELDS,
  GENERATED_TOPIC_KEYS,
  GENERATOR_VERSION,
  GLOBAL_TYPES,
  HTTP_KEYS,
  INFRA_STEMS,
  HTTP_METHODS,
  HTTP_TAGS,
  IDEMPOTENCY_KEYS,
  IDEMPOTENCY_KEY_FORMS,
  IMPERSONATION_TOKEN,
  META_IMPORT_NAMES,
  META_INPUT_KEYS,
  META_KEYS,
  MIDDLEWARES,
  OP_PLACEHOLDER,
  PERMISSION_KEYS,
  PREPARE_KEYS,
  PREPARE_PHASES,
  QUERY_KEYS,
  RECORDERS,
  RETRY_POLICY_KEYS,
  SCOPE_ANY_GRANTED,
  TOPIC_FILE,
  DEFAULT_TOPIC_FILE,
  TOP_KEYS,
  WRAPPER_LOCALS,
  WRITE_METHODS,
  WORKFLOW_ENGINE,
} from "./registry.function.mjs";
import { payloadVersion, topicVersionProblems } from "./topic-versions.function.mjs";
import { workflowFolderProblems, workflowProblems } from "./workflows.function.mjs";

export const CHECK = "gen-service";
const IDENT = /^[A-Za-z_$][\w$]*$/;
const API_CALLEES = new Set(["api", "api.raw", "api.streamIn", "api.streamOut", "api.streamInOut"]);
const WRAPPERS = { defineQuery: "query", defineAction: "action" };

/** One refusal, as a finding (blocking: the generator itself refuses to write). */
export function refusal(rule, file, line, message, fix = null) {
  return finding({
    check: CHECK,
    rule,
    severity: "error",
    path: file,
    line: line ?? null,
    message,
    fix,
    blocking: true,
  });
}

// ---- canonical form and hash ---------------------------------------------------------------

/** JSON with sorted keys and no spaces: the same declaration always gives the same text. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(",")}}`;
  return JSON.stringify(value ?? null);
}

/** First 16 hex of sha256(canonical JSON + the generator version): the stamp in every header. */
export function declarationHash(value) {
  return createHash("sha256")
    .update(canonicalJson(value) + GENERATOR_VERSION)
    .digest("hex")
    .slice(0, 16);
}

/**
 * The part of an endpoint's `meta` that changes the generated wrapper, or null: `app` (a string, not
 * null), `module` (a module key), `input` (the ExportRef) and, on a write, `live` with its `resource` (`liveResource` when the
 * notice names another word than the hooks' `resource`). The other meta fields (risk, actors, invalidates,
 * sensitive, tool, ...) feed the catalogue and write nothing here.
 */
export function emittedMeta(e) {
  const m = e?.meta;
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const out = {};
  if (typeof m.app === "string") out.app = m.app;
  if (typeof m.module === "string") out.module = m.module;
  if (m.input && typeof m.input === "object")
    out.input = { file: m.input.file, export: m.input.export };
  if (e.kind === "action" && m.live === true) out.live = { resource: m.liveResource ?? m.resource };
  return Object.keys(out).length ? out : null;
}

/**
 * What the hash is computed from: the declaration, with each endpoint's `meta` replaced by its
 * emitted part, and only when there is one. A declaration without meta (or whose meta writes
 * nothing) hashes exactly as before meta existed; meta that changes the generated text changes the hash.
 */
export function hashModel(d) {
  if (!d || !Array.isArray(d.endpoints)) return d;
  return {
    ...d,
    endpoints: d.endpoints.map((e) => {
      if (!e || typeof e !== "object" || !("meta" in e)) return e;
      const { meta: _meta, ...rest } = e;
      const emitted = emittedMeta(e);
      return emitted ? { ...rest, meta: emitted } : rest;
    }),
  };
}

// ---- reading the literal -------------------------------------------------------------------

/**
 * The literal evaluator shared by the declaration reader and the endpoint-file reader (read-service.mjs).
 * `where(node)` is what `locs` stores for a node: a 1-based line (one file) or `{ file, line }` (a node of
 * another file, so a refusal names the file it is in). Returns `{ findings, locs, evalNode, evalProps }`:
 * `evalProps(obj, wrapperKey)` evaluates the properties of an object literal into a plain object (the
 * array under `wrapperKey` may hold `defineQuery({...})` / `defineAction({...})` elements).
 */
export function literalReader(ts, sf, file, where = null) {
  const findings = [];
  const locs = new Map();
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const entryOf = where ?? lineOf;
  const bad = (node, why) =>
    findings.push(
      refusal(
        "G8",
        file,
        lineOf(node),
        `the declaration holds ${why}; only literals are allowed (it is read, never run)`,
        "write the value out as a string, number, boolean, null, array or object",
      ),
    );

  function evalNode(node, path, inEndpoints = false) {
    locs.set(path, entryOf(node));
    const n = unwrap(ts, node);
    switch (n.kind) {
      case ts.SyntaxKind.StringLiteral:
      case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
        return n.text;
      case ts.SyntaxKind.NumericLiteral:
        return Number(n.text);
      case ts.SyntaxKind.TrueKeyword:
        return true;
      case ts.SyntaxKind.FalseKeyword:
        return false;
      case ts.SyntaxKind.NullKeyword:
        return null;
      case ts.SyntaxKind.PrefixUnaryExpression:
        if (n.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(n.operand))
          return -Number(n.operand.text);
        break;
      case ts.SyntaxKind.ArrayLiteralExpression:
        return n.elements.map((el, i) => {
          if (ts.isSpreadElement(el)) return bad(el, "a spread");
          return evalNode(el, `${path}.${i}`, inEndpoints);
        });
      case ts.SyntaxKind.ObjectLiteralExpression: {
        const out = {};
        for (const p of n.properties) {
          if (!ts.isPropertyAssignment(p)) {
            bad(
              p,
              ts.isShorthandPropertyAssignment(p) ? "a shorthand property" : "a spread or method",
            );
            continue;
          }
          const k = p.name;
          const key =
            ts.isIdentifier(k) || ts.isStringLiteral(k) || ts.isNumericLiteral(k) ? k.text : null;
          if (key === null) {
            bad(p, "a computed key");
            continue;
          }
          if (key in out) {
            findings.push(refusal("shape", file, lineOf(p), `the key "${key}" appears twice`));
            continue;
          }
          out[key] = evalNode(p.initializer, `${path}.${key}`);
        }
        return out;
      }
      case ts.SyntaxKind.CallExpression:
        // The one call allowed: `defineQuery({...})` / `defineAction({...})` as an endpoint.
        if (
          inEndpoints &&
          ts.isIdentifier(n.expression) &&
          n.expression.text in WRAPPERS &&
          n.arguments.length === 1
        ) {
          const v = evalNode(n.arguments[0], path);
          const kind = WRAPPERS[n.expression.text];
          if (v && typeof v === "object" && !Array.isArray(v)) {
            if ("kind" in v && v.kind !== kind)
              findings.push(
                refusal("shape", file, lineOf(n), `${n.expression.text}() with kind "${v.kind}"`),
              );
            return { kind, ...v };
          }
          return v;
        }
        break;
      default:
    }
    return bad(n, `${ts.SyntaxKind[n.kind]}`);
  }

  /** The properties of the object literal `obj`; the one named `wrapperKey` may hold wrapper calls. */
  function evalProps(obj, wrapperKey = null) {
    const value = {};
    for (const p of obj.properties) {
      if (!ts.isPropertyAssignment(p)) {
        bad(p, "a shorthand property, spread or method");
        continue;
      }
      const key = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null;
      if (key === null) {
        bad(p, "a computed key");
        continue;
      }
      if (key in value) {
        findings.push(refusal("shape", file, lineOf(p), `the key "${key}" appears twice`));
        continue;
      }
      value[key] = evalNode(p.initializer, key, key === wrapperKey);
    }
    return value;
  }
  return { findings, locs, evalNode, evalProps, bad, lineOf };
}

/**
 * Parse the declaration source. Returns `{ value, locs, findings }`: `value` is the plain object
 * (null when the file has no `export const declaration = defineService({...})` or holds a
 * non-literal), `locs` maps a dotted path ("endpoints.2.http") to a 1-based line.
 */
export function parseDeclaration(ts, text, file) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const { findings, locs, evalProps, bad, lineOf } = literalReader(ts, sf, file);

  let init = null;
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    if (!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    for (const d of st.declarationList.declarations)
      if (ts.isIdentifier(d.name) && d.name.text === "declaration" && d.initializer)
        init = d.initializer;
  }
  const call = init && unwrap(ts, init);
  if (
    !call ||
    !ts.isCallExpression(call) ||
    !ts.isIdentifier(call.expression) ||
    call.expression.text !== "defineService" ||
    call.arguments.length !== 1
  ) {
    findings.push(
      refusal(
        "G8",
        file,
        init ? lineOf(init) : 1,
        "the file must hold `export const declaration = defineService({...})`",
      ),
    );
    return { value: null, locs, findings };
  }

  const arg = call.arguments[0];
  if (!ts.isObjectLiteralExpression(unwrap(ts, arg))) {
    bad(arg, "something other than an object");
    return { value: null, locs, findings };
  }
  // `endpoints` elements may be wrapped; evaluate the object, treating that array specially.
  const value = evalProps(unwrap(ts, arg), "endpoints");
  locs.set("", lineOf(call));
  return { value: findings.length ? null : value, locs, findings };
}

export function unwrap(ts, node) {
  let n = node;
  while (
    ts.isParenthesizedExpression(n) ||
    ts.isAsExpression(n) ||
    ts.isSatisfiesExpression?.(n) ||
    ts.isTypeAssertionExpression(n)
  )
    n = n.expression;
  return n;
}

// ---- exports of a source file (G3 entities, G9 handlers) ------------------------------------

/** `{ names, star }`: the names a file exports directly; `star` when it re-exports with `*`. */
export function exportsOf(ts, text, file = "x.ts") {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const names = new Set();
  let star = false;
  const exported = (st) => st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  for (const st of sf.statements) {
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && exported(st) && st.name)
      names.add(st.name.text);
    else if (ts.isVariableStatement(st) && exported(st)) {
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name)) names.add(d.name.text);
    } else if (ts.isExportDeclaration(st) && !st.isTypeOnly) {
      if (!st.exportClause) star = true;
      else if (ts.isNamedExports(st.exportClause))
        for (const el of st.exportClause.elements) if (!el.isTypeOnly) names.add(el.name.text);
    }
  }
  return { names, star };
}

/** Every `api(...)` export of a file: `[{ name, line }]` (`<anonymous>` when not assigned). */
export function apiExports(ts, text, file = "x.ts") {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out = [];
  const calleeName = (e) =>
    ts.isIdentifier(e)
      ? e.text
      : ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)
        ? `${e.expression.text}.${e.name.text}`
        : null;
  (function walk(n) {
    if (ts.isCallExpression(n) && API_CALLEES.has(calleeName(n.expression))) {
      const p = n.parent;
      out.push({
        name:
          p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name) ? p.name.text : "<anonymous>",
        line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
      });
    }
    ts.forEachChild(n, walk);
  })(sf);
  return out;
}

// ---- type text: identifiers and fields ------------------------------------------------------

/** Parse a type text; `{ ok, names, fields }` (type names used, property names written in it). */
export function readTypeText(ts, text) {
  const sf = ts.createSourceFile("t.ts", `type T = ${text};`, ts.ScriptTarget.Latest, true);
  const ok = !(sf.parseDiagnostics ?? []).length && sf.statements.length === 1;
  const names = new Set();
  const bound = new Set();
  const fields = new Set();
  const leftmost = (q) => (ts.isIdentifier(q) ? q.text : leftmost(q.left));
  (function walk(n) {
    if (ts.isTypeReferenceNode(n)) names.add(leftmost(n.typeName));
    else if (ts.isTypeQueryNode(n)) names.add(leftmost(n.exprName));
    else if (ts.isTypeParameterDeclaration(n)) bound.add(n.name.text);
    else if (
      ts.isPropertySignature(n) &&
      n.name &&
      (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name))
    )
      fields.add(n.name.text);
    ts.forEachChild(n, walk);
  })(sf);
  for (const b of bound) names.delete(b);
  return { ok, names, fields };
}

/** The type of the key member in the default form (the `Idempotency-Key` header) and with `idempotency.key: "body"`. */
const HEADER_KEY_TYPE = 'Header<"Idempotency-Key">';
const BODY_KEY_TYPE = "string";

/**
 * True when a request text, written as a type literal (or an intersection of type literals, or
 * those in parentheses), declares `idempotencyKey: Header<"Idempotency-Key">` at its TOP level, as
 * every `idempotencyKey` member it has (a nested object's key does not count). Optional or not:
 * the typed client and the catalogue name the optionality, so it is kept as written. `keyType` is the
 * text of the member's type: the header by default, `string` for a write that declares `idempotency.key: "body"`.
 */
export function inlineKeyOk(ts, text, keyType = HEADER_KEY_TYPE) {
  const sf = ts.createSourceFile("t.ts", `type T = ${text};`, ts.ScriptTarget.Latest, true);
  const walk = (n) => {
    if (ts.isParenthesizedTypeNode(n)) return walk(n.type);
    if (ts.isTypeLiteralNode(n)) return [...n.members];
    if (ts.isIntersectionTypeNode(n)) return n.types.flatMap(walk);
    return [];
  };
  const root = sf.statements[0]?.type;
  const keys = (root ? walk(root) : []).filter(
    (m) =>
      ts.isPropertySignature(m) &&
      m.name &&
      (ts.isIdentifier(m.name) || ts.isStringLiteral(m.name)) &&
      m.name.text === "idempotencyKey",
  );
  return keys.length > 0 && keys.every((m) => m.type?.getText(sf).replace(/\s+/g, "") === keyType);
}

// ---- the checks that read the declaration alone (G1 to G6, G8, G10, G12) --------------------

/**
 * What `locs` stores for a path: a line of the declaration file, or `{ file, line }` for a node of an
 * endpoint file (read-service.mjs); a refusal is reported in the file it is in.
 */
const place = (loc, file) =>
  loc !== null && typeof loc === "object" ? [loc.file, loc.line] : [file, loc ?? null];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v !== "";
const normPath = (p) => p.replace(/:[A-Za-z_]\w*/g, ":");

/**
 * Check the declaration. `ctx` = `{ ts, file, locs, entities }`: `entities` is the Set of names
 * `./entities` exports, or null when there is no such file. Returns findings (all errors).
 */
export function validateDeclaration(d, ctx) {
  const { ts, file, locs } = ctx;
  const out = [];
  const at = (path) => {
    for (let p = path; ; p = p.slice(0, Math.max(0, p.lastIndexOf(".")))) {
      if (locs.has(p)) return locs.get(p);
      if (!p) return null;
    }
  };
  const no = (rule, path, message, fix = null) => {
    const [f, line] = place(at(path), file);
    out.push(refusal(rule, f, line, message, fix));
  };

  if (!isObj(d)) {
    no("shape", "", "the declaration is not an object");
    return out;
  }
  for (const k of Object.keys(d))
    if (!TOP_KEYS.includes(k))
      no(
        "G12",
        k,
        `unknown key "${k}": a Service option other than middlewares, a keyspace pattern or a migrations path cannot be declared`,
        "the generator writes only what the declaration shape names",
      );
  if (!isStr(d.name) || !IDENT.test(d.name.replace(/-/g, "_")))
    no("shape", "name", "name must be a non-empty word (the Encore service name)");
  if (!isStr(d.summary)) no("shape", "summary", "summary must be the service's doc comment text");
  else if (d.summary.includes("*/")) no("shape", "summary", "summary must not contain */");

  // middlewares (G3)
  if (!Array.isArray(d.middlewares)) no("shape", "middlewares", "middlewares must be a list");
  else {
    const seen = new Set();
    d.middlewares.forEach((m, i) => {
      if (typeof m !== "string" || !(m in MIDDLEWARES)) {
        const guardForm = typeof m === "string" && m.startsWith("impersonationGuard");
        no(
          "G3",
          `middlewares.${i}`,
          guardForm
            ? `"${m}": impersonationGuard is written only as "${IMPERSONATION_TOKEN}", which comes with the support-recorder.ts the generator writes`
            : `unknown middleware ${JSON.stringify(m)}; known: ${Object.keys(MIDDLEWARES).join(", ")}`,
        );
      } else if (seen.has(m)) no("G3", `middlewares.${i}`, `middleware "${m}" appears twice`);
      seen.add(m);
    });
  }

  // database, idempotency, audit, erasure
  const needsDb = Array.isArray(d.endpoints) && d.endpoints.length > 0;
  if (d.database !== undefined) {
    const db = d.database;
    if (!isObj(db)) no("shape", "database", "database must be an object");
    else {
      for (const k of Object.keys(db))
        if (!["name", "migrations", "entities", "access"].includes(k))
          no("G12", `database.${k}`, `database.${k} cannot be declared`);
      if (!isStr(db.name)) no("shape", "database.name", "database.name must be a string literal");
      // `access: "global"`: the service sets no tenant and its tables carry no RLS, so every
      // generated wrapper opens `withGlobal(orm, ...)`. Absent: `withTenant(orm, a, ...)`.
      if (db.access !== undefined && !DATABASE_ACCESS.includes(db.access))
        no(
          "shape",
          "database.access",
          `database.access is "global" or absent (found ${JSON.stringify(db.access)})`,
        );
      if (db.migrations !== "./migrations")
        no(
          "G12",
          "database.migrations",
          `migrations must be "./migrations" (found ${JSON.stringify(db.migrations)})`,
        );
      if (!Array.isArray(db.entities) || db.entities.some((e) => !isStr(e) || !IDENT.test(e)))
        no("shape", "database.entities", "database.entities must be a list of entity class names");
      else
        db.entities.forEach((e, i) => {
          if (ctx.entities === null)
            no("G3", `database.entities.${i}`, `entity ${e}: ${ENTITIES_PATH} does not exist`);
          else if (!ctx.entities.has(e))
            no(
              "G3",
              `database.entities.${i}`,
              `unknown entity ${e}: ${ENTITIES_PATH} does not export it`,
            );
        });
    }
  }
  if (d.idempotency !== undefined) {
    const idem = d.idempotency;
    if (!isObj(idem)) no("shape", "idempotency", "idempotency must be an object");
    else {
      for (const k of Object.keys(idem))
        if (!["keyspace", "hours"].includes(k))
          no(
            "G12",
            `idempotency.${k}`,
            k === "pattern" || k === "keyPattern"
              ? "a keyspace pattern cannot be declared: it is <name>/idem/:tenant/:op/:key, and a changed pattern would run a retried write twice"
              : `idempotency.${k} cannot be declared`,
          );
      if (idem.keyspace !== "idempotencyStore")
        no("shape", "idempotency.keyspace", 'idempotency.keyspace must be "idempotencyStore"');
      if (!Number.isInteger(idem.hours) || idem.hours < 1)
        no("shape", "idempotency.hours", "idempotency.hours must be a positive integer");
    }
  }
  if (d.audit !== undefined) {
    if (!isObj(d.audit) || !Array.isArray(d.audit.recorders))
      no("shape", "audit", "audit must be { recorders: [...] }");
    else
      d.audit.recorders.forEach((r, i) => {
        if (!RECORDERS.includes(r))
          no("shape", `audit.recorders.${i}`, `unknown recorder ${JSON.stringify(r)}`);
      });
  }
  if (d.erasure !== undefined) {
    const e = d.erasure;
    if (!isObj(e) || !["standard", "hand"].includes(e.mode))
      no("shape", "erasure", 'erasure must be { mode: "standard", summary } or { mode: "hand" }');
    else if (e.mode === "standard" && (!isStr(e.summary) || e.summary.includes("*/")))
      no("shape", "erasure.summary", "erasure.summary must be the block comment text");
    // an unknown key is refused: it would be ignored by the writer, and a service would believe it
    // had declared something. `name`: the word reported to tenancy and the subscription's prefix when
    // it is not the Encore service name (front-desk reports "front-desk", its service is "frontdesk").
    if (isObj(e)) {
      for (const k of Object.keys(e))
        if (!ERASURE_KEYS.includes(k))
          no("shape", `erasure.${k}`, `erasure.${k} cannot be declared`);
      if (
        e.name !== undefined &&
        (e.mode !== "standard" || !isStr(e.name) || !/^[a-z][a-z0-9-]*$/.test(e.name))
      )
        no(
          "shape",
          "erasure.name",
          'erasure.name is a lower-case word (dashes allowed) and goes with mode "standard"',
        );
    }
  }

  // edgeProof: the block that registers the proof of the client IP our own Workers forward
  if (d.edgeProof !== undefined && d.edgeProof !== true)
    no(
      "shape",
      "edgeProof",
      "edgeProof is true or absent (the block names the secret EdgeWorkerSharedSecret and never a value)",
    );

  // gate (A): a named function the wrapper calls first, before the session is read
  if (d.gate !== undefined) {
    checkRef("gate", d.gate, ["file", "export"], ["file", "export"]);
    const helper = isObj(d.gate) ? d.gate.export : null;
    if (isStr(helper) && /^(require|assert)[A-Z]/.test(helper))
      no(
        "shape",
        "gate.export",
        `the gate ${helper} must not be named require... or assert... (the catalogue reads those names as guards)`,
      );
    if (isStr(helper) && WRAPPER_LOCALS.has(helper))
      no(
        "shape",
        "gate.export",
        `the gate cannot be called ${helper} (a name the generated wrapper uses)`,
      );
    if (!Array.isArray(d.endpoints) || d.endpoints.length === 0)
      no("shape", "gate", "gate is called by the generated endpoints, and there are none");
  }

  // resources and generated resources
  if (d.resources !== undefined) {
    if (!isObj(d.resources) || Object.keys(d.resources).some((k) => k !== "topics"))
      no("shape", "resources", "resources may only hold topics");
    else
      (d.resources.topics ?? []).forEach((t, i) =>
        checkRef(
          `resources.topics.${i}`,
          t,
          ["name", "export", "file"],
          ["name", "export", "file"],
        ),
      );
  }
  function checkRef(path, o, keys, required) {
    if (!isObj(o)) return no("shape", path, "expected an object");
    for (const k of Object.keys(o))
      if (!keys.includes(k)) no("shape", `${path}.${k}`, `unknown key "${k}"`);
    for (const k of required)
      if (!isStr(o[k])) no("shape", `${path}.${k}`, `${k} must be a non-empty string`);
    if (isStr(o.export) && !IDENT.test(o.export))
      no("shape", `${path}.export`, `${o.export} is not an identifier`);
    if (isStr(o.file) && !o.file.startsWith("."))
      no("shape", `${path}.file`, `file must be a relative path (./name)`);
  }
  if (d.generated !== undefined) {
    const g = d.generated;
    if (!isObj(g) || Object.keys(g).some((k) => !["topics", "subscriptions", "crons"].includes(k)))
      no("shape", "generated", "generated may hold topics, subscriptions and crons");
    else {
      (g.topics ?? []).forEach((t, i) => {
        checkRef(`generated.topics.${i}`, t, GENERATED_TOPIC_KEYS, ["name", "export", "payload"]);
        checkTypeImports(`generated.topics.${i}.typeImports`, t.typeImports ?? []);
        // `file`: the generated file this topic is written to (`./src/infra/events` -> src/infra/events.ts), default
        // src/infra/topics.ts. A file of src/infra, no extension, and never the name of another generated infra
        // file; a hand-written file of that name is refused by validateFolder (G21).
        if (isObj(t) && t.file !== undefined) {
          const tp = `generated.topics.${i}.file`;
          if (!isStr(t.file) || !TOPIC_FILE.test(t.file))
            no(
              "shape",
              tp,
              `file is "./src/infra/<name>" (written "./infra/<name>" in the declaration, which sits in src/): a file of src/infra, without an extension (found ${JSON.stringify(t.file)})`,
            );
          else if (
            // Compared case-insensitively (a checkout on a case-insensitive disk would merge two names that differ by case)
            INFRA_STEMS.includes(t.file.slice("./src/infra/".length).toLowerCase())
          )
            no(
              "G21",
              tp,
              `${t.file} is the name of another file of src/infra (${t.file.slice(2)}.ts): a topic file is a file of its own`,
            );
          else if ((d.resources?.topics ?? []).some((r) => isObj(r) && r.file === t.file))
            no(
              "G21",
              tp,
              `${t.file} holds a hand-written topic (resources.topics): a generated file would replace it`,
            );
        }
        if (t.delivery !== undefined && !["at-least-once", "exactly-once"].includes(t.delivery))
          no(
            "shape",
            `generated.topics.${i}.delivery`,
            `delivery must be "at-least-once" or "exactly-once" (Encore's two guarantees)`,
          );
      });
      (g.subscriptions ?? []).forEach((s, i) => {
        const p = `generated.subscriptions.${i}`;
        if (!isObj(s)) return no("shape", p, "expected an object");
        for (const k of Object.keys(s))
          if (
            ![
              "name",
              "export",
              "topic",
              "handler",
              "ackDeadline",
              "maxConcurrency",
              "retryPolicy",
            ].includes(k)
          )
            no("shape", `${p}.${k}`, `unknown key "${k}"`);
        if (!isStr(s.name) || !isStr(s.export)) no("shape", p, "name and export are required");
        checkRef(`${p}.topic`, s.topic, ["export", "file"], ["export", "file"]);
        checkRef(`${p}.handler`, s.handler, ["export", "file"], ["export", "file"]);
        if (
          s.ackDeadline !== undefined &&
          !(typeof s.ackDeadline === "string" && DURATION.test(s.ackDeadline))
        )
          no(
            "shape",
            `${p}.ackDeadline`,
            `ackDeadline must be a duration such as "60s", "10m" or "1h"`,
          );
        if (
          s.maxConcurrency !== undefined &&
          !(Number.isInteger(s.maxConcurrency) && s.maxConcurrency >= 1)
        )
          no("shape", `${p}.maxConcurrency`, "maxConcurrency must be a whole number, 1 or more");
        // `retryPolicy: { minBackoff?, maxBackoff?, maxRetries }`: written as `new Subscription(...,
        // { retryPolicy })` in that order; the surface reads it, so a subscription that sets it today
        // must declare it. The backoffs are durations of one unit ("30s", "10m", "1h").
        if (s.retryPolicy !== undefined) {
          const rp = s.retryPolicy;
          if (!isObj(rp) || Object.keys(rp).some((k) => !RETRY_POLICY_KEYS.includes(k)))
            no(
              "shape",
              `${p}.retryPolicy`,
              "retryPolicy is { minBackoff?: <duration>, maxBackoff?: <duration>, maxRetries: <whole number> }",
            );
          else {
            if (!Number.isInteger(rp.maxRetries) || rp.maxRetries < 0)
              no(
                "shape",
                `${p}.retryPolicy.maxRetries`,
                "retryPolicy.maxRetries must be a whole number, 0 or more",
              );
            for (const k of ["minBackoff", "maxBackoff"])
              if (rp[k] !== undefined && !(typeof rp[k] === "string" && DURATION.test(rp[k])))
                no(
                  "shape",
                  `${p}.retryPolicy.${k}`,
                  `retryPolicy.${k} must be a duration such as "30s", "10m" or "1h"`,
                );
          }
        }
      });
      (g.crons ?? []).forEach((c, i) => {
        const p = `generated.crons.${i}`;
        if (!isObj(c)) return no("shape", p, "expected an object");
        for (const k of Object.keys(c))
          if (!["name", "export", "title", "every", "schedule", "endpoint"].includes(k))
            no("shape", `${p}.${k}`, `unknown key "${k}"`);
        if (!isStr(c.name) || !isStr(c.export) || !isStr(c.title))
          no("shape", p, "name, export and title are required");
        if (isStr(c.every) === isStr(c.schedule))
          no("shape", p, "a cron job has exactly one of every and schedule");
        if (isStr(c.every) && !DURATION.test(c.every))
          no("shape", `${p}.every`, `every must be a duration such as "30m" or "1h"`);
        if (isStr(c.schedule) && c.schedule.trim().split(/\s+/).length !== 5)
          no("shape", `${p}.schedule`, "schedule is a cron expression of exactly five fields");
        checkRef(`${p}.endpoint`, c.endpoint, ["export", "file"], ["export", "file"]);
      });
      // Names that must be unique: each export (one file per kind, one namespace per service folder)
      // and each resource name inside its kind (Encore refuses a duplicate topic, subscription or cron).
      const seenExport = new Map();
      for (const kind of ["topics", "subscriptions", "crons"])
        (g[kind] ?? []).forEach((x, i) => {
          if (!isObj(x) || !isStr(x.export)) return;
          const where = `generated.${kind}.${i}`;
          if (seenExport.has(x.export))
            no(
              "G5",
              `${where}.export`,
              `export ${x.export} is already used by ${seenExport.get(x.export)}`,
            );
          else seenExport.set(x.export, where);
        });
      for (const kind of ["topics", "subscriptions", "crons"]) {
        const names = new Map();
        (g[kind] ?? []).forEach((x, i) => {
          if (!isObj(x) || !isStr(x.name)) return;
          if (names.has(x.name))
            no(
              "G5",
              `generated.${kind}.${i}.name`,
              `${kind.slice(0, -1)} name ${x.name} is declared twice`,
            );
          else names.set(x.name, i);
        });
      }
    }
  }
  // G22: the event versions of the generated topics (apps/academorix/docs/src/internal/standards/event-versioning.md, from the declaration)
  if (isObj(d.generated) && Array.isArray(d.generated.topics))
    for (const x of topicVersionProblems(d.generated.topics)) no("G22", x.path, x.message);
  // G23: `workflows: true` writes the engine's triggers; nothing else in the declaration may take their names
  for (const x of workflowProblems(d)) no(x.rule, x.path, x.message);

  function checkTypeImports(path, list) {
    if (!Array.isArray(list)) return no("shape", path, "typeImports must be a list");
    list.forEach((t, i) => {
      if (
        !isObj(t) ||
        !isStr(t.from) ||
        !Array.isArray(t.names) ||
        t.names.some((n) => !IDENT.test(n))
      )
        no("shape", `${path}.${i}`, "a type import is { from, names: [...] }");
    });
  }

  // endpoints
  if (!Array.isArray(d.endpoints)) no("shape", "endpoints", "endpoints must be a list");
  const names = new Map();
  const routes = new Map();
  let hasAction = false;
  let hasKeyed = false;
  let hasAudited = false;
  (Array.isArray(d.endpoints) ? d.endpoints : []).forEach((e, i) => {
    const p = `endpoints.${i}`;
    if (!isObj(e)) return no("shape", p, "an endpoint is an object");
    if (e.kind !== "query" && e.kind !== "action")
      return no("shape", p, 'an endpoint has kind "query" or "action"');
    const allowed = e.kind === "action" ? ACTION_KEYS : QUERY_KEYS;
    for (const k of Object.keys(e))
      if (!allowed.includes(k))
        no("shape", `${p}.${k}`, `${e.kind} "${e.name}": unknown key "${k}"`);
    const label = `${e.kind} ${e.name ?? `#${i}`}`;
    if (!isStr(e.name) || !IDENT.test(e.name))
      no("shape", `${p}.name`, `${label}: name must be an identifier`);
    // `doc: null` is an endpoint with no JSDoc today (the typed client copies a JSDoc, so none is
    // invented); an absent `doc` is still refused.
    if (e.doc !== null && (!isStr(e.doc) || e.doc.includes("*/")))
      no(
        "shape",
        `${p}.doc`,
        `${label}: doc must be the JSDoc text (no */), or null when the endpoint has none today`,
      );
    // http (G4, G2, G5)
    const h = e.http;
    let method = null;
    if (!isObj(h)) no("shape", `${p}.http`, `${label}: http is { method, path, expose, auth }`);
    else {
      for (const k of Object.keys(h))
        if (!HTTP_KEYS.includes(k))
          no(
            "G4",
            `${p}.http.${k}`,
            `${label}: http.${k} is refused until a service needs it (then it is added with a test)`,
          );
      // `tags`: only the three owner-reviewed words, each once; they decide who may call the
      // endpoint while the academy is read-only or suspended and inside a support session.
      if (
        h.tags !== undefined &&
        (!Array.isArray(h.tags) ||
          h.tags.length === 0 ||
          h.tags.some((t) => !HTTP_TAGS.includes(t)) ||
          new Set(h.tags).size !== h.tags.length)
      )
        no(
          "G4",
          `${p}.http.tags`,
          `${label}: http.tags is a non-empty list of ${HTTP_TAGS.join(", ")}, each at most once`,
        );
      // `sensitive`: Encore keeps the request and response out of traces; written as `sensitive: true`
      if (h.sensitive !== undefined && h.sensitive !== true)
        no("G4", `${p}.http.sensitive`, `${label}: http.sensitive is true or absent`);
      // An exposed endpoint is `expose: true, auth: true`. An internal endpoint or a cron target is
      // `expose: false`, with `auth` true, false or absent (absent is not written in `api()` either); the
      // values are the literals true and false, nothing else.
      if (h.expose === false) {
        if (h.auth !== undefined && typeof h.auth !== "boolean")
          no("G4", `${p}.http.auth`, `${label}: http.auth is true, false or absent`);
      } else if (h.expose !== true || h.auth !== true)
        no(
          "G4",
          `${p}.http`,
          `${label}: an exposed endpoint is expose: true, auth: true; an internal one is expose: false (auth true, false or absent)`,
        );
      if (!HTTP_METHODS.includes(h.method))
        no(
          "shape",
          `${p}.http.method`,
          `${label}: method must be one of ${HTTP_METHODS.join(", ")}`,
        );
      else method = h.method;
      if (!isStr(h.path) || !h.path.startsWith("/"))
        no("G5", `${p}.http.path`, `${label}: path must start with "/"`);
      else if (method) {
        const route = `${method} ${normPath(h.path)}`;
        if (routes.has(route))
          no(
            "G5",
            `${p}.http`,
            `${label}: same method and path as ${routes.get(route)} (${route})`,
          );
        else routes.set(route, e.name);
      }
    }
    if (isStr(e.name)) {
      if (names.has(e.name)) no("G5", `${p}.name`, `two endpoints are called ${e.name}`);
      names.set(e.name, i);
    }
    // `permission: "none"`: no caller at all. It belongs to an internal endpoint with no session
    // (`expose: false`, `auth` false or absent: a cron target) and nothing in it can be decided without a
    // caller: no prepare, before, afterCommit or finish (they take the caller), no meta (the app gate and
    // the input check sit after the permission), and for a write no key and no audit line.
    if (e.permission === "none") {
      if (!isObj(e.http) || e.http.expose !== false || e.http.auth === true)
        no(
          "G4",
          `${p}.permission`,
          `${label}: permission "none" (no caller) is for an internal endpoint: http.expose false with auth false or absent`,
        );
      for (const k of ["prepare", "before", "afterCommit", "finish", "meta"])
        if (e[k] !== undefined)
          no("G4", `${p}.${k}`, `${label}: permission "none" has no caller, so ${k} is refused`);
      if (e.kind === "action" && (e.idempotency !== null || e.audit !== null))
        no(
          "G1",
          `${p}.permission`,
          `${label}: a write with permission "none" has idempotency: null and audit: null (no caller to key or to record)`,
        );
    } else if (isObj(e.http) && e.http.expose === false && e.http.auth !== true)
      no(
        "G4",
        `${p}.http`,
        `${label}: an internal endpoint with no session (auth false or absent) has no caller: declare permission: "none", or auth: true`,
      );
    // kind rules (G1, G2)
    const perm = e.permission;
    const keyOk = isObj(perm) && isStr(perm.key);
    if (isObj(perm)) {
      for (const k of Object.keys(perm))
        if (!PERMISSION_KEYS.includes(k))
          no("shape", `${p}.permission.${k}`, `${label}: unknown key "${k}" in permission`);
      const sc = perm.scope;
      // `or`: either of these keys is enough (a read open to two roles); a refusal carries the
      // service's own stable code of the FIRST key. The check is `can(a, key, null)` for each, so it
      // goes only with `scope: null` (a grant anywhere in the tree), a query, and no duplicate.
      if (perm.or !== undefined) {
        if (
          !Array.isArray(perm.or) ||
          perm.or.length === 0 ||
          perm.or.some((k) => !isStr(k) || !/^[a-z][\w.-]*$/.test(k)) ||
          new Set([perm.key, ...perm.or]).size !== perm.or.length + 1
        )
          no(
            "shape",
            `${p}.permission.or`,
            `${label}: permission.or is a non-empty list of other permission keys, each once`,
          );
        if (sc !== null)
          no(
            "shape",
            `${p}.permission.or`,
            `${label}: permission.or goes with scope: null (the check is a grant anywhere in the tree)`,
          );
        if (e.kind !== "query")
          no("shape", `${p}.permission.or`, `${label}: permission.or is for a read`);
      }
      // `"anyGranted"`: the permission is held on ANY granted path, answered with the service's
      // own stable code `<service>_missing_permission_<key>` (the wrapper derives both).
      if (sc === SCOPE_ANY_GRANTED) {
        if (!keyOk)
          no("shape", `${p}.permission`, `${label}: scope "anyGranted" needs a permission key`);
      } else if (sc !== null) {
        // The scope hook: a named function `(a) => scopePath` of the service, called before the
        // permission check. `null` (granted anywhere in the tree) stays the default; a service that
        // checks at the academy root says so here, because `null` would admit a branch-level holder.
        if (!isObj(sc) || Object.keys(sc).some((k) => k !== "from"))
          no(
            "shape",
            `${p}.permission.scope`,
            `${label}: permission.scope is null, "${SCOPE_ANY_GRANTED}" or { from: { file, export } }`,
          );
        else {
          checkRef(`${p}.permission.scope.from`, sc.from, ["file", "export"], ["file", "export"]);
          const helper = isObj(sc.from) ? sc.from.export : null;
          if (isStr(helper) && /^(require|assert)[A-Z]/.test(helper))
            no(
              "shape",
              `${p}.permission.scope.from.export`,
              `${label}: the scope helper ${helper} must not be named require... or assert... (the catalogue reads those names as guards)`,
            );
          if (isStr(helper) && WRAPPER_LOCALS.has(helper))
            no(
              "shape",
              `${p}.permission.scope.from.export`,
              `${label}: the scope helper cannot be called ${helper} (a name the generated wrapper uses)`,
            );
        }
      }
    }
    if (e.kind === "action") {
      hasAction = true;
      // `idempotency: null` (with `audit: null`): a write with no key and no audit line, in one tenant
      // transaction. Never defaulted: a write that has no key says so. A write that records needs the key.
      const noKey = e.idempotency === null;
      if (!noKey) hasKeyed = true;
      // "member": no check before the replay; the rule stays in the handler (it reads the row).
      if (!keyOk && perm !== "member" && perm !== "none")
        no(
          "G1",
          `${p}.permission`,
          `${label}: a write must have permission.key (a permission), "member" (the rule is in the handler) or "none" (no caller: an internal endpoint)`,
        );
      if (noKey) {
        if (e.audit !== null)
          no(
            "G1",
            `${p}.idempotency`,
            `${label}: a write that records an audit line needs idempotency (the key is what makes a retry safe); idempotency: null goes with audit: null`,
          );
        if (e.db === false)
          no(
            "shape",
            `${p}.db`,
            `${label}: db: false is not supported with idempotency: null (a write with no key and no transaction has nothing to wrap)`,
          );
        if (e.before !== undefined)
          no(
            "shape",
            `${p}.before`,
            `${label}: before runs inside the replay, and idempotency: null has none; use prepare ({ caller: true, async: true }) for a step ahead of the transaction`,
          );
      } else if (!isObj(e.idempotency) || !isStr(e.idempotency.op))
        no(
          "G1",
          `${p}.idempotency`,
          `${label}: a write must be idempotent (idempotency.op), or idempotency: null together with audit: null`,
        );
      else {
        for (const k of Object.keys(e.idempotency))
          if (!IDEMPOTENCY_KEYS.includes(k))
            no("shape", `${p}.idempotency.${k}`, `${label}: unknown key "${k}" in idempotency`);
        // `key`: where the request carries the key; absent = the header, `"body"` = a plain field
        if (e.idempotency.key !== undefined && !IDEMPOTENCY_KEY_FORMS.includes(e.idempotency.key))
          no(
            "shape",
            `${p}.idempotency.key`,
            `${label}: idempotency.key is ${IDEMPOTENCY_KEY_FORMS.map((f) => `"${f}"`).join(", ")} or absent (the Idempotency-Key header)`,
          );
        // `op` is the cache key of a retry: plain text and {a.userID} {a.tenantID} {req.<field>} only.
        if (/[{}`$\\]/.test(e.idempotency.op.replace(OP_PLACEHOLDER, "")))
          no(
            "G1",
            `${p}.idempotency.op`,
            `${label}: idempotency.op may hold plain text and the placeholders {a.userID}, {a.tenantID} and {req.<field>} only (no other brace, $, backtick or backslash)`,
          );
      }
      // `audit: null` is a write that records no audit line today: it is written out, never
      // defaulted (a missing `audit` is still refused), and its handler answers the response itself.
      if (e.audit === null) {
        // nothing is recorded, none is invented
      } else if (!isObj(e.audit) || !isStr(e.audit.action))
        no(
          "G1",
          `${p}.audit`,
          `${label}: a write must have an audit action (audit.action), or audit: null when it records none today`,
        );
      else {
        hasAudited = true;
        for (const k of Object.keys(e.audit))
          if (!AUDIT_KEYS.includes(k))
            no("shape", `${p}.audit.${k}`, `${label}: unknown key "${k}" in audit`);
      }
      if (method === "GET") no("G2", `${p}.http.method`, `${label}: an action cannot be a GET`);
      // The request is `Idem & ...`, or ONE imported interface that carries the header itself
      // (the typed client names it); validateFolder reads that interface.
      const namedRequest =
        typeof e.request === "string" &&
        IDENT.test(e.request) &&
        Array.isArray(e.typeImports) &&
        e.typeImports.some(
          (t) => isObj(t) && Array.isArray(t.names) && t.names.includes(e.request),
        );
      // ... or a type literal that declares the key itself, at its top level.
      // `idempotency.key: "body"`: the key is a plain `idempotencyKey: string` field, never `Idem` or the header
      const bodyKey = isObj(e.idempotency) && e.idempotency.key === "body";
      const inlineKeyed =
        typeof e.request === "string" &&
        inlineKeyOk(ts, e.request, bodyKey ? BODY_KEY_TYPE : HEADER_KEY_TYPE);
      if (noKey) {
        // no key, so the request carries none (as for a read); it may be null
        if (typeof e.request === "string" && /\bIdem\b|idempotencyKey/.test(e.request))
          no(
            "G1",
            `${p}.request`,
            `${label}: a write with idempotency: null carries no idempotency key: drop Idem / idempotencyKey from the request`,
          );
      } else if (bodyKey) {
        if (
          typeof e.request !== "string" ||
          /\bIdem\b/.test(e.request) ||
          !(namedRequest || inlineKeyed)
        )
          no(
            "G1",
            `${p}.request`,
            `${label}: with idempotency.key "body" the request must be one imported interface that declares idempotencyKey: string, or a type literal that declares it (optional or not), and must not include Idem (that is the Idempotency-Key header)`,
          );
      } else if (
        typeof e.request !== "string" ||
        !(/\bIdem\b/.test(e.request) || namedRequest || inlineKeyed)
      )
        no(
          "G1",
          `${p}.request`,
          `${label}: a write's request must include Idem (the Idempotency-Key header), be one imported interface that declares idempotencyKey: Header<"Idempotency-Key">, or be a type literal that declares it (optional or not); a key that is a plain body field is declared with idempotency.key: "body"`,
        );
    } else {
      if (!(keyOk || perm === "member" || perm === "none"))
        no(
          "shape",
          `${p}.permission`,
          `${label}: a query has permission { key, scope: null }, "member" or "none" (no caller: an internal endpoint)`,
        );
      // `postReason`: a read whose request travels in a body (a filter object): POST, with the
      // reason written down. It changes nothing in the wrapper; it only lifts the G2 refusal.
      if (e.postReason !== undefined && (!isStr(e.postReason) || e.postReason.trim() === ""))
        no("shape", `${p}.postReason`, `${label}: postReason is a non-empty sentence`);
      if (e.postReason !== undefined && method !== "POST")
        no("G2", `${p}.postReason`, `${label}: postReason is for a read that is a POST`);
      if (method && WRITE_METHODS.includes(method) && !(method === "POST" && isStr(e.postReason)))
        no("G2", `${p}.http.method`, `${label}: a query cannot be a ${method}`);
      if (typeof e.request === "string" && /\bIdem\b|idempotencyKey/.test(e.request))
        no("G2", `${p}.request`, `${label}: a query carries no idempotency key`);
    }
    // `prepare` (both kinds): runs after the permission check, before the transaction (a query) or
    // the replay (an action); it reads the request, so there must be one.
    if (e.prepare !== undefined) {
      checkRef(`${p}.prepare`, e.prepare, PREPARE_KEYS, ["file", "export"]);
      // `phase: "beforePermission"`: the input check runs right after the session is read and
      // BEFORE the permission line (a write whose malformed input is answered before a refusal
      // today). Absent: after the permission, the default.
      if (
        isObj(e.prepare) &&
        e.prepare.phase !== undefined &&
        !PREPARE_PHASES.includes(e.prepare.phase)
      )
        no(
          "shape",
          `${p}.prepare.phase`,
          `${label}: prepare.phase is "beforePermission" or absent (found ${JSON.stringify(e.prepare.phase)})`,
        );
      // `caller`: the function takes the session's AuthData first, `prepare(a, req)` (`prepare(a)`
      // when there is no request); `async`: the wrapper awaits it (it may call another service,
      // which is still before the connection is used). Both are `true` or absent.
      if (isObj(e.prepare))
        for (const k of ["caller", "async"])
          if (e.prepare[k] !== undefined && e.prepare[k] !== true)
            no("shape", `${p}.prepare.${k}`, `${label}: prepare.${k} is true or absent`);
      // without `caller` the function reads the request alone, so there must be one
      if (e.request === null && !(isObj(e.prepare) && e.prepare.caller === true))
        no(
          "shape",
          `${p}.prepare`,
          `${label}: prepare reads the request, but request is null (a prepare that takes the caller, prepare.caller, may have none)`,
        );
    }
    // `finish`: runs after the transaction closed. A write: after the audit step, inside the
    // replay, so its answer is the response and may throw (the commit is done, nothing is stored).
    // A read: after the transaction, outside it (names from other services, filters by scope).
    // `finish(out)`; `caller` adds the AuthData after it, `request` adds the request after that.
    if (e.finish !== undefined) {
      checkRef(`${p}.finish`, e.finish, FINISH_KEYS, ["file", "export"]);
      if (isObj(e.finish))
        for (const k of ["caller", "request"])
          if (e.finish[k] !== undefined && e.finish[k] !== true)
            no("shape", `${p}.finish.${k}`, `${label}: finish.${k} is true or absent`);
      if (isObj(e.finish) && e.finish.request === true && e.request === null)
        no(
          "shape",
          `${p}.finish.request`,
          `${label}: finish.request needs a request, and it has none`,
        );
    }
    // `db: false` (a read only): the handler opens no transaction, so the wrapper writes no `getOrm()`
    // and no `withTenant`: `handler({ a }, req?, prepared?)`. For a read that never used the database.
    if (e.db !== undefined) {
      if (e.db !== false) no("shape", `${p}.db`, `${label}: db is false, or absent`);
      else if (e.kind === "query" && e.finish !== undefined)
        no(
          "shape",
          `${p}.db`,
          `${label}: a read with db: false has no transaction to finish after; drop finish`,
        );
      // a write with db: false (a job queued through another service, no row of its own): the
      // handler answers the response itself, so nothing is audited by the wrapper
      else if (e.kind === "action" && e.audit !== null)
        no(
          "shape",
          `${p}.db`,
          `${label}: a write with db: false records no audit line of its own: audit must be null`,
        );
      else if (e.kind === "action" && e.afterCommit !== undefined)
        no(
          "shape",
          `${p}.db`,
          `${label}: a write with db: false has no commit to run afterCommit after`,
        );
    }
    // `before` (a write only): an async step INSIDE the replay, first, ahead of `getOrm`: a call to
    // another service whose answer the transaction needs. `before(a, req)`; its answer is the
    // handler's argument after `prepared`.
    if (e.before !== undefined && e.kind === "action") {
      checkRef(`${p}.before`, e.before, BEFORE_KEYS, ["file", "export"]);
      const helper = isObj(e.before) ? e.before.export : null;
      if (isStr(helper) && WRAPPER_LOCALS.has(helper))
        no(
          "shape",
          `${p}.before.export`,
          `${label}: before cannot be called ${helper} (a name the generated wrapper uses)`,
        );
    }
    // `afterCommit` (a write that audits): `afterCommit(a, req, out)` runs after the transaction and
    // BEFORE the audit line, inside the replay: a publish or a delete that happens between the
    // commit and the audit today. A write with `audit: null` has no such step to keep.
    if (e.afterCommit !== undefined && e.kind === "action") {
      checkRef(`${p}.afterCommit`, e.afterCommit, AFTER_COMMIT_KEYS, ["file", "export"]);
      const helper = isObj(e.afterCommit) ? e.afterCommit.export : null;
      if (isStr(helper) && WRAPPER_LOCALS.has(helper))
        no(
          "shape",
          `${p}.afterCommit.export`,
          `${label}: afterCommit cannot be called ${helper} (a name the generated wrapper uses)`,
        );
      if (e.audit === null)
        no(
          "shape",
          `${p}.afterCommit`,
          `${label}: afterCommit sits between the commit and the audit line; a write with audit: null has none, keep the step in the handler or finish`,
        );
    }
    // `meta` (both kinds): literals only. Written into the wrapper: `module` (the service's module
    // gate, `gate.requireModule`, first after the session is read), `app` (assertApp), `input`
    // (validateInput) and, on a write, `live` + `resource` (one record-changed notice per
    // `ActionResult.live` entry). The other keys feed the catalogue and are not read here.
    if (e.meta !== undefined) {
      const m = e.meta;
      const mp = `${p}.meta`;
      if (!isObj(m)) no("shape", mp, `${label}: meta is an object`);
      else {
        for (const k of Object.keys(m))
          if (!META_KEYS.includes(k))
            no(
              "shape",
              `${mp}.${k}`,
              `${label}: unknown key "${k}" in meta (the keys are ${META_KEYS.join(", ")})`,
            );
        // `app`: an add-on id (`AddOnId`); null = the core. The type of the call checks the id itself.
        if (m.app !== undefined && m.app !== null && !(isStr(m.app) && APP_KEY.test(m.app)))
          no(
            "shape",
            `${mp}.app`,
            `${label}: meta.app is an add-on id (lower snake case string) or null`,
          );
        // `module`: a module key of MODULE_FLAGS; the service's `./gate.ts` exports `gate`
        // (services/platform/service-kit/module-gate.ts `makeModuleGate`). The type of the call checks the key itself.
        if (m.module !== undefined && !(isStr(m.module) && MODULE_KEY.test(m.module)))
          no(
            "shape",
            `${mp}.module`,
            `${label}: meta.module is a module key of MODULE_FLAGS (a lower camel case string)`,
          );
        // the wrapper imports the module gate as `gate` from ./gate: a service gate of that name clashes
        if (isStr(m.module) && isObj(d.gate) && d.gate.export === "gate")
          no(
            "shape",
            `${mp}.module`,
            `${label}: meta.module imports the module gate as \`gate\` from ./gate, and the service's own gate is called gate; rename the service gate`,
          );
        if (isStr(m.app) && d.name === "tenancy")
          no(
            "shape",
            `${mp}.app`,
            `${label}: meta.app asks tenancy for the plan, and tenancy cannot call its own client; check the app in the handler`,
          );
        // `input`: the request's zod schema, an ExportRef of the service folder
        if (m.input !== undefined) {
          checkRef(`${mp}.input`, m.input, META_INPUT_KEYS, META_INPUT_KEYS);
          if (isObj(m.input) && isStr(m.input.export)) {
            if (META_IMPORT_NAMES.has(m.input.export) || WRAPPER_LOCALS.has(m.input.export))
              no(
                "shape",
                `${mp}.input.export`,
                `${label}: meta.input.export cannot be called ${m.input.export} (a name the generated wrapper uses)`,
              );
          }
          if (e.request === null)
            no(
              "shape",
              `${mp}.input`,
              `${label}: meta.input checks the request, but request is null`,
            );
        }
        // `public`: listed in the public OpenAPI (ACA-2743, scripts/deploy/openapi.mjs); true or absent
        if (m.public !== undefined && m.public !== true)
          no("shape", `${mp}.public`, `${label}: meta.public is true or absent`);
        if (m.resource !== undefined && !isStr(m.resource))
          no("shape", `${mp}.resource`, `${label}: meta.resource is a non-empty string`);
        // `liveResource`: the word of the live notice when it differs from the hooks' `resource`; it
        // changes nothing but the string written into `recordChange(...)`, so it needs a live write
        if (m.liveResource !== undefined) {
          if (!isStr(m.liveResource))
            no("shape", `${mp}.liveResource`, `${label}: meta.liveResource is a non-empty string`);
          else if (m.live !== true)
            no(
              "shape",
              `${mp}.liveResource`,
              `${label}: meta.liveResource is the word of the live notice; it needs meta.live: true`,
            );
        }
        // `live`: a write announces each `ActionResult.live` entry once the transaction has committed
        if (m.live !== undefined) {
          if (e.kind !== "action")
            no(
              "shape",
              `${mp}.live`,
              `${label}: meta.live is for a write; a read announces nothing`,
            );
          else if (typeof m.live !== "boolean")
            no("shape", `${mp}.live`, `${label}: meta.live is true or false`);
          else if (m.live === true) {
            if (!isStr(m.resource))
              no(
                "shape",
                `${mp}.live`,
                `${label}: meta.live needs meta.resource (the key the notice names)`,
              );
            if (e.audit === null)
              no(
                "shape",
                `${mp}.live`,
                `${label}: meta.live reads ActionResult.live, and a write with audit: null answers the response itself`,
              );
          }
        }
      }
    }
    checkRef(`${p}.handler`, e.handler, ["file", "export"], ["file", "export"]);
    // request and response text (G6, G10)
    if (e.request !== null && !isStr(e.request))
      no("shape", `${p}.request`, `${label}: request is type text or null`);
    if (!isStr(e.response)) no("shape", `${p}.response`, `${label}: response is type text`);
    checkTypeImports(`${p}.typeImports`, e.typeImports);
    const imported = new Set();
    if (Array.isArray(e.typeImports))
      for (const t of e.typeImports)
        if (isObj(t) && Array.isArray(t.names)) t.names.forEach((n) => imported.add(n));
    const used = new Set();
    for (const [field, text] of [
      ["request", e.request],
      ["response", e.response],
    ]) {
      if (!isStr(text)) continue;
      const t = readTypeText(ts, text);
      if (!t.ok) {
        no("shape", `${p}.${field}`, `${label}: ${field} is not a valid type`);
        continue;
      }
      for (const n of t.names) {
        used.add(n);
        if (!imported.has(n) && !GLOBAL_TYPES.has(n))
          no(
            "G10",
            `${p}.${field}`,
            `${label}: ${field} names ${n}, which typeImports does not import and is not a global`,
            "add it to typeImports",
          );
      }
      if (field === "request")
        for (const f of t.fields)
          if (FORBIDDEN_REQUEST_FIELDS.includes(f))
            no(
              "G6",
              `${p}.request`,
              `${label}: the request has a field named ${f}; tenant and scope come from the session, never from the request`,
            );
    }
    for (const n of imported)
      if (!used.has(n))
        no(
          "shape",
          `${p}.typeImports`,
          `${label}: typeImports names ${n}, which neither request nor response uses`,
        );
  });
  if (hasAction || needsDb) {
    if (d.database === undefined && Array.isArray(d.endpoints) && d.endpoints.length)
      no("shape", "database", "generated endpoints need database (getOrm)");
    if (hasAction) {
      if (hasKeyed && d.idempotency === undefined)
        no("shape", "idempotency", "a write needs idempotency");
      if (hasAudited && (!isObj(d.audit) || !(d.audit.recorders ?? []).includes("recordAudit")))
        no("shape", "audit", 'a write that audits needs audit.recorders to include "recordAudit"');
    }
  }

  // handWritten
  if (!isObj(d.handWritten) || !Array.isArray(d.handWritten.endpoints))
    no("shape", "handWritten", "handWritten is { endpoints: [{ export, file }] }");
  else
    d.handWritten.endpoints.forEach((h, i) =>
      checkRef(`handWritten.endpoints.${i}`, h, ["export", "file"], ["export", "file"]),
    );
  return out;
}

// ---- the checks that read the rest of the folder (G3 reverse, G7, G9, G11) -------------------

/**
 * `ctx` = `{ ts, file, locs, serviceDir, read(repoRel) -> text|undefined, list() -> [repoRel],
 * generatedHeader(text) -> bool, unsplit }`. `unsplit` skips the two checks that only hold once the
 * handlers have been moved out of the endpoint files (G9 handler exists, G7 declared twice).
 */
export function validateFolder(d, ctx) {
  const { ts, file, locs, serviceDir } = ctx;
  const id = serviceDir.replace(/^services\//, "");
  const home = places(id);
  const out = [];
  const at = (path) => {
    for (let p = path; ; p = p.slice(0, Math.max(0, p.lastIndexOf(".")))) {
      if (locs.has(p)) return locs.get(p);
      if (!p) return null;
    }
  };
  const no = (rule, path, message, fix = null) => {
    const [f, line] = place(at(path), file);
    out.push(refusal(rule, f, line, message, fix));
  };
  const resolve = (rel) => {
    const base = posix.join(serviceDir, rel);
    for (const c of [`${base}.ts`, `${base}/index.ts`]) if (ctx.read(c) !== undefined) return c;
    return null;
  };
  const exportCache = new Map();
  const exportsIn = (rel) => {
    const f = resolve(rel);
    if (!f) return null;
    if (!exportCache.has(f)) exportCache.set(f, exportsOf(ts, ctx.read(f), f));
    return exportCache.get(f);
  };
  const needExport = (path, ref, what) => {
    const ex = exportsIn(ref.file);
    if (!ex) return no("G9", path, `${what}: ${ref.file} does not exist`);
    if (!ex.names.has(ref.export) && !ex.star)
      no("G9", path, `${what}: ${ref.file} does not export ${ref.export}`);
  };

  const endpoints = d.endpoints ?? [];
  if (!ctx.unsplit)
    endpoints.forEach((e, i) => {
      needExport(`endpoints.${i}.handler`, e.handler, `${e.kind} ${e.name} handler`);
      if (e.prepare) needExport(`endpoints.${i}.prepare`, e.prepare, `${e.kind} ${e.name} prepare`);
      if (e.finish) needExport(`endpoints.${i}.finish`, e.finish, `${e.kind} ${e.name} finish`);
      if (e.before) needExport(`endpoints.${i}.before`, e.before, `${e.kind} ${e.name} before`);
      if (e.afterCommit)
        needExport(`endpoints.${i}.afterCommit`, e.afterCommit, `${e.kind} ${e.name} afterCommit`);
      const helper =
        isObj(e.permission) && isObj(e.permission.scope) ? e.permission.scope.from : null;
      if (helper)
        needExport(`endpoints.${i}.permission.scope.from`, helper, `${e.kind} ${e.name} scope`);
    });
  // `meta.input` is not a handler either: its schema file must exist and export it, whatever `unsplit` says
  endpoints.forEach((e, i) => {
    const input = isObj(e.meta) ? e.meta.input : null;
    if (
      isObj(input) &&
      isStr(input.file) &&
      input.file.startsWith(".") &&
      isStr(input.export) &&
      IDENT.test(input.export)
    )
      needExport(`endpoints.${i}.meta.input`, input, `${e.kind} ${e.name} meta.input`);
  });
  // the gate is not a handler: it stays where it is, so it is checked on an unsplit folder too
  if (d.gate && endpoints.length) needExport("gate", d.gate, "gate");
  (d.handWritten?.endpoints ?? []).forEach((h, i) => {
    const f = resolve(h.file);
    const found = f ? apiExports(ts, ctx.read(f), f).some((x) => x.name === h.export) : false;
    if (!found)
      no(
        "G9",
        `handWritten.endpoints.${i}`,
        `handWritten ${h.export}: no \`export const ${h.export} = api(\` in ${h.file}`,
      );
  });
  (d.resources?.topics ?? []).forEach((t, i) =>
    needExport(`resources.topics.${i}`, t, `topic ${t.name}`),
  );
  // a topic the generator itself writes (`generated.topics`, in `topics.ts` or its named `file`) need not exist
  // yet: the first run writes it, and a subscription of the same service may name it
  const generatedTopic = (ref) =>
    isObj(ref) &&
    (d.generated?.topics ?? []).some(
      (t) => isObj(t) && t.export === ref.export && (t.file ?? DEFAULT_TOPIC_FILE) === ref.file,
    );
  (d.generated?.subscriptions ?? []).forEach((s, i) => {
    if (!generatedTopic(s.topic))
      needExport(`generated.subscriptions.${i}.topic`, s.topic, `subscription ${s.name} topic`);
    needExport(`generated.subscriptions.${i}.handler`, s.handler, `subscription ${s.name} handler`);
  });
  (d.generated?.crons ?? []).forEach((c, i) =>
    needExport(`generated.crons.${i}.endpoint`, c.endpoint, `cron ${c.name} endpoint`),
  );
  // G21: a named topics file is generated: it replaces nothing a person wrote. (The default topics.ts is
  // the generator's too, and is guarded at write time like every generated file, by --adopt.)
  (d.generated?.topics ?? []).forEach((t, i) => {
    if (!isObj(t) || !isStr(t.file) || !TOPIC_FILE.test(t.file)) return;
    const f = posix.join(serviceDir, `${t.file.slice(2)}.ts`);
    const text = ctx.read(f);
    if (text !== undefined && !ctx.generatedHeader(text))
      no(
        "G21",
        `generated.topics.${i}.file`,
        `${f} exists and is hand-written (no GENERATED header): the generator would replace it; a generated topics file must be a file of its own`,
        `move what ${f} holds that is not the topic to another file and delete it, or name another file`,
      );
  });

  // G22: the payload of a versioned generated topic carries that literal `version: N` in the file it is
  // imported from (the same rule event-versions.mjs applies to a hand-written events.ts)
  (d.generated?.topics ?? []).forEach((t, i) => {
    if (!isObj(t) || t.internalJob === true || !Number.isInteger(t.version) || !isStr(t.payload))
      return;
    const p = `generated.topics.${i}`;
    const from = (Array.isArray(t.typeImports) ? t.typeImports : []).find(
      (x) => isObj(x) && Array.isArray(x.names) && x.names.includes(t.payload),
    )?.from;
    if (!isStr(from))
      return no(
        "G22",
        `${p}.payload`,
        `topic ${t.name}: its payload ${t.payload} is not in typeImports, so its version cannot be read`,
      );
    if (!from.startsWith("."))
      return no(
        "G22",
        `${p}.typeImports`,
        `topic ${t.name}: its payload ${t.payload} comes from ${from}; declare it in a file of the service, where its \`version: ${t.version}\` can be read`,
      );
    const f = resolve(from);
    const v = f ? payloadVersion(ts, ctx.read(f), t.payload, f) : undefined;
    if (v === undefined)
      no("G22", `${p}.payload`, `topic ${t.name}: ${from} does not declare ${t.payload}`);
    else if (v === null)
      no(
        "G22",
        `${p}.payload`,
        `topic ${t.name}: ${t.payload} (${f}) has no literal \`version: ${t.version}\``,
        `add \`version: ${t.version};\` to ${t.payload}`,
      );
    else if (v !== t.version)
      no(
        "G22",
        `${p}.version`,
        `topic ${t.name}: version is ${t.version} but ${t.payload} (${f}) carries \`version: ${v}\``,
      );
  });

  // G23: `workflows: true` runs the service's own engine (`workflows()` in ./workflows.function), and its triggers are
  // written by the generator only
  if (d.workflows === true || isObj(d.workflows)) {
    needExport(
      "workflows",
      { ...WORKFLOW_ENGINE, file: fixedHandFiles(id).workflows },
      "workflows: true engine",
    );
    const triggers = posix.join(serviceDir, home.workflows);
    const files = ctx
      .list()
      .filter(
        (f) =>
          f.endsWith(".ts") &&
          !f.endsWith(".test.ts") &&
          !f.endsWith(".d.ts") &&
          !f.endsWith(`/${DECLARATION_FILE_NAME}`),
      )
      .map((f) => {
        const text = ctx.read(f) ?? "";
        return { path: f, text, generated: ctx.generatedHeader(text) };
      })
      // a generated file that is not the triggers' (api.ts, a topics file) is rewritten from the declaration
      .filter((f) => f.path === triggers || !f.generated);
    for (const x of workflowFolderProblems(d, files, triggers)) no("G23", x.path, x.message);
  }

  // ---- request types: a named interface is read, an op's {req.x} is checked ------------------------
  const sourceCache = new Map();
  const sourceOf = (f) => {
    if (!sourceCache.has(f))
      sourceCache.set(f, ts.createSourceFile(f, ctx.read(f), ts.ScriptTarget.Latest, true));
    return sourceCache.get(f);
  };
  const isExported = (st) => st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  /**
   * The interface `name` imported from `from`. `unsplit`: the types may still sit in an old
   * endpoint file, so the folder's files are searched when `from` does not exist yet.
   */
  function findInterface(name, from) {
    const f = resolve(from);
    const files = f
      ? [f]
      : ctx.unsplit
        ? ctx
            .list()
            .filter(
              (x) =>
                x.endsWith(".ts") &&
                !x.endsWith(".test.ts") &&
                !x.endsWith(".d.ts") &&
                !x.endsWith(`/${DECLARATION_FILE_NAME}`),
            )
        : [];
    for (const candidate of files) {
      const sf = sourceOf(candidate);
      const decl = sf.statements.find(
        (st) => ts.isInterfaceDeclaration(st) && st.name.text === name,
      );
      if (decl) return { decl, sf, exported: isExported(decl), inOldFile: !f };
    }
    return null;
  }
  const memberName = (m, sf) => (m.name ? m.name.getText(sf).replace(/^["']|["']$/g, "") : null);
  const importOf = (e, name) => (e.typeImports ?? []).find((t) => t.names?.includes(name));
  /** Top-level property names of a request text (type literals, intersections, named interfaces); null when unreadable. */
  function requestFields(e) {
    const sf = ts.createSourceFile("t.ts", `type T = ${e.request};`, ts.ScriptTarget.Latest, true);
    const walkType = (n) => {
      if (ts.isParenthesizedTypeNode(n)) return walkType(n.type);
      if (ts.isTypeLiteralNode(n))
        return new Set(n.members.map((m) => memberName(m, sf)).filter(Boolean));
      if (ts.isIntersectionTypeNode(n)) {
        const all = n.types.map(walkType);
        return all.some((x) => x === null) ? null : new Set(all.flatMap((x) => [...x]));
      }
      if (ts.isTypeReferenceNode(n) && ts.isIdentifier(n.typeName)) {
        const name = n.typeName.text;
        if (name === "Idem") return new Set(["idempotencyKey"]);
        const imp = importOf(e, name);
        const found = imp && findInterface(name, imp.from);
        if (!found || found.decl.heritageClauses?.length) return null;
        return new Set(found.decl.members.map((m) => memberName(m, found.sf)).filter(Boolean));
      }
      return null;
    };
    return sf.statements[0]?.type ? walkType(sf.statements[0].type) : null;
  }
  function checkRequestTypes() {
    endpoints.forEach((e, i) => {
      if (typeof e.request !== "string") return;
      const path = `endpoints.${i}`;
      const label = `${e.kind} ${e.name}`;
      const named =
        IDENT.test(e.request) && !GLOBAL_TYPES.has(e.request) ? importOf(e, e.request) : null;
      if (named) {
        const found = findInterface(e.request, named.from);
        if (!found) {
          // a query's type that is not an interface (an alias) was never read; a write's must be
          // (a write with no key has nothing to read from it)
          if (e.kind === "action" && e.idempotency !== null)
            no(
              "G1",
              `${path}.request`,
              `${label}: ${e.request} must be an interface in ${named.from} (its idempotencyKey is read from it)`,
            );
        } else {
          const { decl, sf } = found;
          if (decl.heritageClauses?.length)
            no(
              "G1",
              `${path}.request`,
              `${label}: ${e.request} extends another type; a named request is read from its own members, so declare them in the interface itself`,
            );
          if (!found.exported && !found.inOldFile)
            no("G9", `${path}.request`, `${label}: ${named.from} does not export ${e.request}`);
          const key = decl.members.find((m) => memberName(m, sf) === "idempotencyKey");
          for (const m of decl.members) {
            const f = memberName(m, sf);
            if (FORBIDDEN_REQUEST_FIELDS.includes(f))
              no(
                "G6",
                `${path}.request`,
                `${label}: ${e.request} has a field named ${f}; tenant and scope come from the session, never from the request`,
              );
          }
          if (e.kind === "action" && e.idempotency === null) {
            if (key)
              no(
                "G1",
                `${path}.request`,
                `${label}: ${e.request} declares idempotencyKey, and the write has idempotency: null (no key is read)`,
              );
          } else if (e.kind === "action") {
            const type = key?.type?.getText(sf).replace(/\s+/g, "");
            // `idempotency.key: "body"`: a plain string field; otherwise the header. Optional or not:
            // the typed client and the catalogue name it as written
            const bodyKey = e.idempotency?.key === "body";
            if (!key || type !== (bodyKey ? BODY_KEY_TYPE : HEADER_KEY_TYPE))
              no(
                "G1",
                `${path}.request`,
                bodyKey
                  ? `${label}: ${e.request} must declare idempotencyKey: string (idempotency.key is "body": the key is a plain field of the request)`
                  : `${label}: ${e.request} must declare idempotencyKey: Header<"Idempotency-Key"> (a write's request carries the key; a plain body field is declared with idempotency.key: "body")`,
              );
          } else if (key)
            no("G2", `${path}.request`, `${label}: a query carries no idempotency key`);
        }
      }
      // every {req.<field>} of an op is a field of the request
      if (e.kind !== "action" || typeof e.idempotency?.op !== "string") return;
      const used = [...e.idempotency.op.matchAll(OP_PLACEHOLDER)]
        .map((m) => m[1])
        .filter((x) => x.startsWith("req."))
        .map((x) => x.slice(4));
      if (!used.length) return;
      const fields = requestFields(e);
      if (fields === null)
        no(
          "G1",
          `${path}.idempotency.op`,
          `${label}: {req.${used[0]}} cannot be checked: the request is made of types the generator cannot read (use a type literal, Idem, or an imported interface)`,
        );
      else
        for (const f of used)
          if (!fields.has(f))
            no(
              "G1",
              `${path}.idempotency.op`,
              `${label}: the op names {req.${f}}, which is not a field of the request`,
            );
    });
  }

  checkRequestTypes();

  // G7: every api() export of the folder is generated or listed
  const generated = new Map(endpoints.map((e) => [e.name, e]));
  const listed = new Set((d.handWritten?.endpoints ?? []).map((h) => `${h.file}:${h.export}`));
  const apiTs = posix.join(serviceDir, home.api);
  for (const f of ctx.list()) {
    if (!f.endsWith(".ts") || f.endsWith(".test.ts") || f.endsWith(".d.ts")) continue;
    if (f === apiTs || f.endsWith(`/${DECLARATION_FILE_NAME}`)) continue;
    // the workflow sweeper is written by `workflows: true` (a stale one is an orphan, found by --check)
    if (f === posix.join(serviceDir, home.workflows) && ctx.generatedHeader(ctx.read(f) ?? ""))
      continue;
    const base = f.slice(serviceDir.length + 1).replace(/\.ts$/, "");
    for (const x of apiExports(ts, ctx.read(f), f)) {
      if (generated.has(x.name)) {
        if (!ctx.unsplit)
          no(
            "G7",
            "endpoints",
            `${x.name} is declared as generated but is also written by hand at ${f}:${x.line}`,
            "move its handler out and delete the api() call",
          );
      } else if (!listed.has(`./${base}:${x.name}`))
        no(
          "G7",
          "handWritten",
          `${f}:${x.line}: api() export ${x.name} is neither generated nor in handWritten.endpoints`,
          "declare it in handWritten.endpoints",
        );
    }
  }
  // A hand-written api.ts (no GENERATED header: the first conversion, written with --adopt) is replaced by
  // the generated one: an api() export in it that the declaration does not generate would be lost. A service
  // with no generated endpoint gets no api.ts, and its hand-written one stays.
  const apiText = endpoints.length ? ctx.read(apiTs) : undefined;
  if (apiText !== undefined && !ctx.generatedHeader(apiText))
    for (const x of apiExports(ts, apiText, apiTs))
      if (!generated.has(x.name))
        no(
          "G7",
          "endpoints",
          `${apiTs}:${x.line}: api() export ${x.name} is hand-written in api.ts and not declared: the generated api.ts would drop it`,
          "declare it as an endpoint, or move it to its own file and list it in handWritten.endpoints",
        );
  // an api() in a generated api.ts on disk is replaced by the next write; `--check` finds it stale

  // G11: standard erasure needs erasure.ts generated or of the standard shape
  if (d.erasure?.mode === "standard") {
    const f = posix.join(serviceDir, home.erasure);
    const text = ctx.read(f);
    if (text !== undefined && !ctx.generatedHeader(text) && !standardErasure(ts, text))
      no(
        "G11",
        "erasure",
        `${home.erasure} is not generated and not the standard shape (it has other exports or passes options to handleTenantErasure)`,
        'declare erasure: { mode: "hand" }',
      );
  }
  // G20: src/infra/cache.ts is written from `idempotency` and holds that keyspace only. A hand-written cache.ts
  // with another export or another keyspace (a job-input store, a rate-limit counter) would be
  // overwritten silently by the first run; refuse until the keyspace has a home of its own.
  if (d.idempotency !== undefined) {
    const f = posix.join(serviceDir, home.cache);
    const text = ctx.read(f);
    if (text !== undefined && !ctx.generatedHeader(text)) {
      const others = [...exportsOf(ts, text, "cache.ts").names].filter(
        (n) => n !== "idempotencyStore",
      );
      const sf = ts.createSourceFile("cache.ts", text, ts.ScriptTarget.Latest, true);
      let keyspaces = 0;
      (function walk(n) {
        if (
          ts.isNewExpression(n) &&
          ts.isIdentifier(n.expression) &&
          n.expression.text.endsWith("Keyspace")
        )
          keyspaces++;
        ts.forEachChild(n, walk);
      })(sf);
      if (others.length || keyspaces > 1)
        no(
          "G20",
          "idempotency",
          `${f} is not generated and holds more than idempotencyStore (${[...others, ...(keyspaces > 1 && !others.length ? [`${keyspaces} keyspaces`] : [])].join(", ")}): the generator would overwrite it`,
          "move the other keyspace to its own file (for example job-input.ts) and import it from there, then run the generator",
        );
    }
  }
  // G25: `edgeProof` registers the secret EdgeWorkerSharedSecret, which the service declares by hand in
  // src/infra/secrets.ts (with its other secrets; a secret is declared once per service) as `edgeWorkerSharedSecret`
  if (d.edgeProof === true) {
    const f = `${serviceDir}/${fixedHandFiles(id).secrets.slice(2)}.ts`;
    const text = ctx.read(f);
    const sf =
      text === undefined ? null : ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true);
    const declared =
      sf !== null &&
      sf.statements.some(
        (st) =>
          ts.isVariableStatement(st) &&
          st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
          st.declarationList.declarations.some(
            (v) =>
              ts.isIdentifier(v.name) &&
              v.name.text === "edgeWorkerSharedSecret" &&
              v.initializer !== undefined &&
              ts.isCallExpression(v.initializer) &&
              ts.isIdentifier(v.initializer.expression) &&
              v.initializer.expression.text === "secret" &&
              v.initializer.arguments.length === 1 &&
              ts.isStringLiteralLike(v.initializer.arguments[0]) &&
              v.initializer.arguments[0].text === "EdgeWorkerSharedSecret",
          ),
      );
    if (!declared)
      no(
        "G25",
        "edgeProof",
        `edgeProof is true and ${f} does not export \`edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret")\``,
        'declare it in src/infra/secrets.ts: export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");',
      );
  }
  // G3 reverse: a hand-written support-recorder.ts without impersonationGuard
  if (!(d.middlewares ?? []).includes(IMPERSONATION_TOKEN)) {
    const f = posix.join(serviceDir, home.supportRecorder);
    const text = ctx.read(f);
    if (text !== undefined && !ctx.generatedHeader(text))
      no(
        "G3",
        "middlewares",
        `${home.supportRecorder} exists but middlewares has no ${IMPERSONATION_TOKEN}`,
      );
  }
  return out;
}

const DECLARATION_FILE_NAME = "service.declaration.ts";

/** The standard erasure.ts: exactly `onTenantErasure` and `_tenantErasure`, no options argument. */
function standardErasure(ts, text) {
  const { names } = exportsOf(ts, text, "erasure.ts");
  if (names.size !== 2 || !names.has("onTenantErasure") || !names.has("_tenantErasure"))
    return false;
  const sf = ts.createSourceFile("erasure.ts", text, ts.ScriptTarget.Latest, true);
  let ok = false;
  (function walk(n) {
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === "handleTenantErasure"
    )
      ok = n.arguments.length === 4;
    ts.forEachChild(n, walk);
  })(sf);
  return ok;
}
