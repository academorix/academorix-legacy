// What a hand-written endpoint is, read from source with the TypeScript parser (nothing is run). The
// codemod `to-declaration` asks this module, per `api()` call: is it of the STANDARD SHAPE the generator
// can write (then a plan: the zones of the body and the model entry), or does it stay by hand (then ONE
// reason, in the words services/venue/facilities, academorix/calendar-sync and platform/activity use in
// their `handWritten` lists, plus a stable id the dry run counts by)?
//
// The standard shape (the order of the wrapper in packages/academorix/cli/src/core/gen/functions/emit.function.mjs):
//
//   export const NAME = api(
//     { expose: true, auth: true, method, path[, tags] },
//     async (req: REQ): Promise<RES> =>
//       guard(async () => {
//         const a = tenantCaller();
//         [input checks]                                  zone 0, before the permission line
//         requirePermission(a, "key", null);              a literal key, scope null (or no check: "member")
//         [input checks]                                  zone 1, becomes `prepare`
//         return withTenant(await getOrm(), a, async (em) => { ... });          a read, or
//         return idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey },
//           async () => {
//             [requirePermission(...)]                    inside the replay: the generated order moves it before
//             [steps before the transaction]              zone 2, becomes `before`
//             const out = await withTenant(...);          one transaction (or `return withTenant(...)`: audit null)
//             await recordAudit(a, a.tenantID, { action: "x.y", ..., idempotencyKey: req.idempotencyKey });
//             return out;
//           });
//       }),
//   );
//
// Everything else is "hand" with one reason. A reason is a sentence a person can act on.
import { posix } from "node:path";
import { readTypeText, unwrap } from "../../../../gen/functions/declaration.function.mjs";
import {
  GLOBAL_TYPES,
  HTTP_TAGS,
  OP_PLACEHOLDER,
} from "../../../../gen/functions/registry.function.mjs";
import { optionSensitive } from "./sensitive.function.mjs";

// ---- the reasons --------------------------------------------------------------------------------

/** id -> the sentence written in `handWritten` (the first one wins per endpoint, in this order of checks). */
export const REASONS = {
  internal:
    "internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only",
  unauthenticated:
    "raw or unauthenticated (auth: false); the generator writes authenticated endpoints only",
  raw: "raw or streaming endpoint (api.raw / api.stream*); the generator writes typed endpoints only",
  "http-option":
    "an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag)",
  "not-top-level":
    "an api() call that is not `export const <name> = api(...)` at the top of a file",
  "called-in-file": "the endpoint is called as a function from other code of its own file",
  "handler-shape":
    "the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response",
  "request-untyped": "the request parameter has no type annotation or is optional",
  "no-session":
    "the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)",
  "session-caller": "the session is read with caller(), which does not need an active academy",
  "session-helper":
    "the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller()",
  "ends-helper":
    "the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant",
  "after-uses-prepared":
    "a step after the transaction uses a value computed before it, or a value computed after the commit is used after the audit line",
  "ends-wrong":
    "the handler does not end in one `withTenant(...)` transaction (a read) or one `idempotent(...)` replay (a write)",
  "tx-shape":
    "the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)",
  "multi-tx":
    "more than one transaction or a different transaction helper (withScope, withGlobal, withSystem)",
  "write-not-action":
    "a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)",
  "read-writes": "a GET that runs inside idempotent(): neither a query nor an action",
  "perm-helper":
    "the permission is checked by a helper (authorize, requireX), so no single permission key can be declared",
  "perm-scope": "the permission is checked at a scope computed from the session or the request",
  "perm-key": "the permission key is not a string literal",
  "perm-place":
    "the permission check is not a plain statement at the top of the handler or of the replay (it sits in a branch, after the transaction or twice)",
  "idem-args":
    "the replay is not `idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey })`",
  "idem-key-body": "the idempotency key is a body field, not the `Idempotency-Key` header",
  "idem-op":
    "the replay op is built from a value the declaration cannot express (only `{req.field}`, `{a.userID}` and `{a.tenantID}` are allowed)",
  "audit-shape":
    'the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction',
  "audit-system": "the audit line is recorded as the system (recordSystemAudit)",
  "audit-place":
    "an audit line is recorded inside the transaction or in a place the wrapper does not record it",
  "after-commit": "work between the commit and the audit line (a publish, a call, a delete)",
  "after-audit": "work after the audit line, or a response that is not the transaction's result",
  "after-tx": "work after the transaction in a read (the answer is changed after the read)",
  "early-return": "a return before the transaction (an early answer)",
  "local-decl": "a function, class or `let` declared before the transaction",
  "zones-both": "input checks on both sides of the permission check",
  "replay-uses-prepared": "a step inside the replay uses a value computed before the replay",
  shadow: "a name declared in the transaction body shadows a value computed before it",
  "type-unresolved":
    "a type of the request or response is neither imported, declared in its file nor global (an alias import, a default or a namespace import)",
  collision:
    "a name the codemod would write (…Handler, prepare…, before…) already exists in the file",
  generator: "the generator refuses the declaration",
  "service-db":
    "db.ts or orm.ts is not the standard file the generator writes, and a generated endpoint needs the database declared",
  "service-cache":
    "cache.ts is not the standard idempotency keyspace the generator writes, and a generated write needs it declared",
  "service-audit":
    "audit-publish.ts is not the standard recorder file the generator writes, and a generated write that audits needs it declared",
};

/** A reason as `{ id, text }`; `detail` is appended after a colon. */
const why = (id, detail = null) => ({
  id,
  text: detail ? `${REASONS[id]}: ${detail}` : REASONS[id],
});

// ---- small helpers -------------------------------------------------------------------------------

const API_CALLEES = new Set(["api", "api.raw", "api.streamIn", "api.streamOut", "api.streamInOut"]);
const TX_HELPERS = new Set(["withTenant", "withGlobal", "withScope", "withSystem"]);

export const isExported = (ts, st) =>
  st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

export function calleeName(ts, e) {
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression))
    return `${e.expression.text}.${e.name.text}`;
  return null;
}

/** The JSDoc text of a statement as the declaration's `doc` writes it, and where the comment starts. */
export function docOf(ts, sf, st) {
  const ranges = ts.getLeadingCommentRanges(sf.text, st.getFullStart()) ?? [];
  const r = [...ranges].reverse().find((c) => sf.text.startsWith("/**", c.pos));
  if (!r) return { doc: null, start: st.getStart(sf) };
  const inner = sf.text.slice(r.pos + 3, r.end - 2);
  let doc;
  if (!inner.includes("\n")) doc = inner.trim();
  else {
    const lines = inner.split("\n").map((l) => l.replace(/^\s*\* ?/, "").replace(/\s+$/, ""));
    while (lines.length && lines[0] === "") lines.shift();
    while (lines.length && lines.at(-1) === "") lines.pop();
    doc = lines.join("\n");
  }
  return { doc: doc === "" ? null : doc, start: r.pos };
}

/** Every identifier a binding names (`a`, `{ a, b: [c] }`). */
export function bindingNames(ts, name, out = []) {
  if (ts.isIdentifier(name)) out.push(name.text);
  else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name))
    for (const el of name.elements) if (ts.isBindingElement(el)) bindingNames(ts, el.name, out);
  return out;
}

/** True when `name` is read or written in `node` (a property name or a type position is not). */
export function usesName(ts, node, name) {
  let found = false;
  (function walk(n) {
    if (found) return;
    if (ts.isIdentifier(n) && n.text === name) {
      const p = n.parent;
      const isPropName =
        (ts.isPropertyAccessExpression(p) && p.name === n) ||
        (ts.isPropertyAssignment(p) && p.name === n) ||
        (ts.isBindingElement(p) && p.propertyName === n) ||
        (ts.isPropertySignature(p) && p.name === n) ||
        (ts.isMethodDeclaration(p) && p.name === n) ||
        (ts.isTypeReferenceNode(p) && p.typeName === n) ||
        (ts.isQualifiedName(p) && p.right === n);
      if (!isPropName) found = true;
      return;
    }
    ts.forEachChild(n, walk);
  })(node);
  return found;
}

/** Names declared at the top level of a statement list; `bad` lists declarations the codemod will not move. */
export function declaredIn(ts, stmts) {
  const names = [];
  const bad = [];
  for (const st of stmts) {
    if (ts.isVariableStatement(st)) {
      const isLet = !(st.declarationList.flags & ts.NodeFlags.Const);
      for (const d of st.declarationList.declarations) {
        const n = bindingNames(ts, d.name);
        names.push(...n);
        if (isLet) bad.push(...n);
      }
    } else if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) {
      if (st.name) {
        names.push(st.name.text);
        bad.push(st.name.text);
      }
    }
  }
  return { names, bad };
}

/** Top-level `return` statements of a block, not those of nested functions. */
export function topReturns(ts, node) {
  const out = [];
  (function walk(n) {
    if (ts.isReturnStatement(n)) out.push(n);
    if (n !== node && (ts.isFunctionLike(n) || ts.isClassDeclaration(n) || ts.isClassExpression(n)))
      return;
    ts.forEachChild(n, walk);
  })(node);
  return out;
}

function callsNamed(ts, node, names) {
  const out = [];
  (function walk(n) {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && names.has(n.expression.text))
      out.push(n);
    ts.forEachChild(n, walk);
  })(node);
  return out;
}

const hasAwait = (ts, node) => {
  let found = false;
  (function walk(n) {
    if (found) return;
    if (ts.isAwaitExpression(n)) found = true;
    else if (!(n !== node && ts.isFunctionLike(n))) ts.forEachChild(n, walk);
  })(node);
  return found;
};

// ---- a file --------------------------------------------------------------------------------------

/** `import { X, type Y as Z } from "spec"` -> name (local) -> `{ spec, imported, alias, typeOnly, kind }`. */
function importMap(ts, sf) {
  const m = new Map();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    const spec = st.moduleSpecifier.text;
    const c = st.importClause;
    if (!c) continue;
    if (c.name) m.set(c.name.text, { spec, imported: "default", alias: false, kind: "default" });
    const nb = c.namedBindings;
    if (nb && ts.isNamespaceImport(nb))
      m.set(nb.name.text, { spec, imported: "*", alias: false, kind: "namespace" });
    if (nb && ts.isNamedImports(nb))
      for (const el of nb.elements)
        m.set(el.name.text, {
          spec,
          imported: (el.propertyName ?? el.name).text,
          alias: Boolean(el.propertyName),
          kind: "named",
        });
  }
  return m;
}

/** Top-level declarations that can be a type: name -> `{ node, exported }`; and every top-level name. */
function localTable(ts, sf) {
  const types = new Map();
  const all = new Set();
  for (const st of sf.statements) {
    const ex = Boolean(isExported(ts, st));
    if (
      ts.isInterfaceDeclaration(st) ||
      ts.isTypeAliasDeclaration(st) ||
      ts.isEnumDeclaration(st) ||
      ts.isClassDeclaration(st)
    ) {
      if (st.name) {
        types.set(st.name.text, { node: st, exported: ex });
        all.add(st.name.text);
      }
    } else if (ts.isFunctionDeclaration(st) && st.name) all.add(st.name.text);
    else if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations)
        for (const n of bindingNames(ts, d.name)) all.add(n);
    else if (ts.isImportDeclaration(st)) {
      const c = st.importClause;
      if (c?.name) all.add(c.name.text);
      const nb = c?.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) all.add(nb.name.text);
      if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) all.add(el.name.text);
    }
  }
  return { types, all };
}

/**
 * Analyse one source file of a service. `rel` is its path inside the service folder, `absFile` the path
 * the facts reader reads, `moved` the module the file will have after the codemod (api.ts becomes
 * endpoints.ts), `permissionSource(line)` the facts reader's word for the api() call at that line.
 * Returns `{ sf, imports, locals, endpoints }`; each endpoint is
 * `{ name, rel, line, status: "declared" | "hand", reason, plan, stmt }`.
 */
export function analyseFile(ts, { rel, text, absFile, moduleOf, permissionSource }) {
  const sf = ts.createSourceFile(absFile, text, ts.ScriptTarget.Latest, true);
  const imports = importMap(ts, sf);
  const locals = localTable(ts, sf);
  const endpoints = [];
  const lineOf = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  const calls = [];
  (function walk(n) {
    if (ts.isCallExpression(n)) {
      const c = calleeName(ts, n.expression);
      if (c && API_CALLEES.has(c)) calls.push({ call: n, callee: c });
    }
    ts.forEachChild(n, walk);
  })(sf);

  for (const { call, callee } of calls) {
    const decl = call.parent;
    const stmt = decl?.parent?.parent;
    const top =
      decl &&
      ts.isVariableDeclaration(decl) &&
      ts.isIdentifier(decl.name) &&
      stmt &&
      ts.isVariableStatement(stmt) &&
      stmt.parent === sf &&
      isExported(ts, stmt) &&
      stmt.declarationList.declarations.length === 1;
    if (!top) {
      endpoints.push({
        name:
          decl && ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name)
            ? decl.name.text
            : "<anonymous>",
        rel,
        line: lineOf(call),
        status: "hand",
        reason: why("not-top-level"),
      });
      continue;
    }
    const name = decl.name.text;
    const base = { name, rel, line: lineOf(call), stmt };
    if (callee !== "api") {
      endpoints.push({ ...base, status: "hand", reason: why("raw") });
      continue;
    }
    const r = analyseApi(ts, {
      sf,
      rel,
      call,
      stmt,
      name,
      imports,
      locals,
      moduleOf,
      permissionSource: () => permissionSource?.(lineOf(call)) ?? null,
    });
    endpoints.push({
      ...base,
      ...r,
      permissionInsideReplay: permissionInsideReplay(ts, call),
      sensitiveOption: optionSensitive(ts, call),
    });
  }

  // an endpoint called as a function elsewhere in its own file cannot lose its `export const`
  for (const e of endpoints) {
    if (e.status !== "declared") continue;
    let used = false;
    (function walk(n) {
      if (used) return;
      if (
        ts.isIdentifier(n) &&
        n.text === e.name &&
        n.parent !== e.stmt.declarationList.declarations[0]
      ) {
        const p = n.parent;
        const isDeclName = ts.isVariableDeclaration(p) && p.name === n;
        if (!isDeclName && !(ts.isPropertyAccessExpression(p) && p.name === n)) used = true;
      }
      ts.forEachChild(n, walk);
    })(sf);
    if (used) Object.assign(e, { status: "hand", reason: why("called-in-file"), plan: undefined });
  }
  return { sf, imports, locals, endpoints };
}

/**
 * True when a literal `requirePermission(...)` sits inside the callback of an `idempotent(...)` call of this
 * endpoint: the check runs inside the replay today (the replay may answer first), and the generated order
 * (permission, input, replay) would move it ahead of the replay. Read for every endpoint, hand ones too.
 */
export function permissionInsideReplay(ts, call) {
  let found = false;
  (function walk(n) {
    if (found) return;
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === "idempotent"
    ) {
      const cb = n.arguments[2];
      if (cb && callsNamed(ts, cb, new Set(["requirePermission"])).length > 0) found = true;
    }
    ts.forEachChild(n, walk);
  })(call);
  return found;
}

// ---- one api() call -------------------------------------------------------------------------------

const hand = (id, detail) => ({ status: "hand", reason: why(id, detail) });

function analyseApi(ts, ctx) {
  const { sf, call, stmt, name } = ctx;
  const text = (n) => n.getText(sf);
  const str = (n) => {
    if (!n) return null;
    const u = unwrap(ts, n);
    return ts.isStringLiteral(u) || ts.isNoSubstitutionTemplateLiteral(u) ? u.text : null;
  };

  // ---- options
  if (call.arguments.length !== 2) return hand("handler-shape");
  const opts = unwrap(ts, call.arguments[0]);
  if (!ts.isObjectLiteralExpression(opts))
    return hand("http-option", "the options are not an object literal");
  const o = new Map();
  for (const p of opts.properties) {
    const k =
      ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
        ? p.name.text
        : null;
    if (k === null) return hand("http-option", "a spread or computed option");
    o.set(k, p.initializer);
  }
  const isBool = (n, v) =>
    n && unwrap(ts, n).kind === (v ? ts.SyntaxKind.TrueKeyword : ts.SyntaxKind.FalseKeyword);
  if (!o.has("expose") || isBool(o.get("expose"), false)) return hand("internal");
  if (!isBool(o.get("expose"), true)) return hand("http-option", "expose is not a literal");
  if (!o.has("auth") || isBool(o.get("auth"), false)) return hand("unauthenticated");
  if (!isBool(o.get("auth"), true)) return hand("http-option", "auth is not a literal");
  for (const k of o.keys())
    if (!["expose", "auth", "method", "path", "tags"].includes(k))
      return hand("http-option", `option ${k}`);
  const method = str(o.get("method"));
  const path = str(o.get("path"));
  if (!method || !["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method))
    return hand("http-option", "method is not one literal verb");
  if (!path || !path.startsWith("/")) return hand("http-option", "path is not a literal");
  let tags;
  if (o.has("tags")) {
    const arr = unwrap(ts, o.get("tags"));
    if (!ts.isArrayLiteralExpression(arr))
      return hand("http-option", "tags are not a literal list");
    tags = arr.elements.map((e) => str(e));
    if (tags.some((t) => t === null || !HTTP_TAGS.includes(t)))
      return hand("http-option", "a tag the generator does not know");
  }

  // ---- the function
  const fn = unwrap(ts, call.arguments[1]);
  if (!ts.isArrowFunction(fn) || !fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword))
    return hand("handler-shape");
  if (fn.parameters.length > 1) return hand("handler-shape");
  let reqText = null;
  let reqName = null;
  let reqPattern = null;
  let reqPatternNames = [];
  if (fn.parameters.length === 1) {
    const p = fn.parameters[0];
    if (!p.type || p.questionToken || p.initializer || p.dotDotDotToken)
      return hand("request-untyped");
    reqText = text(p.type);
    if (ts.isIdentifier(p.name)) reqName = p.name.text;
    else if (ts.isObjectBindingPattern(p.name)) {
      reqName = "req";
      reqPattern = text(p.name);
      reqPatternNames = bindingNames(ts, p.name);
    } else return hand("handler-shape");
  }
  const ret = fn.type;
  if (
    !ret ||
    !ts.isTypeReferenceNode(ret) ||
    !ts.isIdentifier(ret.typeName) ||
    ret.typeName.text !== "Promise" ||
    ret.typeArguments?.length !== 1
  )
    return hand("handler-shape");
  const resText = text(ret.typeArguments[0]);

  // body: guard(async () => { ... }) as the whole result
  let g = fn.body;
  if (ts.isBlock(g)) {
    if (
      g.statements.length !== 1 ||
      !ts.isReturnStatement(g.statements[0]) ||
      !g.statements[0].expression
    )
      return hand("handler-shape");
    g = g.statements[0].expression;
  }
  g = unwrap(ts, g);
  if (
    !ts.isCallExpression(g) ||
    !ts.isIdentifier(g.expression) ||
    g.expression.text !== "guard" ||
    g.arguments.length !== 1
  )
    return hand("handler-shape");
  const inner = unwrap(ts, g.arguments[0]);
  if (
    !ts.isArrowFunction(inner) ||
    inner.parameters.length !== 0 ||
    !ts.isBlock(inner.body) ||
    !inner.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
  )
    return hand("handler-shape");
  const body = [...inner.body.statements];

  // ---- the session
  const first = body[0];
  let sessionDecl =
    first &&
    ts.isVariableStatement(first) &&
    first.declarationList.declarations.length === 1 &&
    ts.isIdentifier(first.declarationList.declarations[0].name) &&
    first.declarationList.declarations[0].initializer &&
    unwrap(ts, first.declarationList.declarations[0].initializer);
  const awaitedSession = Boolean(sessionDecl) && ts.isAwaitExpression(sessionDecl);
  if (awaitedSession) sessionDecl = unwrap(ts, sessionDecl.expression);
  if (!sessionDecl || !ts.isCallExpression(sessionDecl) || !ts.isIdentifier(sessionDecl.expression))
    return hand("no-session");
  if (sessionDecl.expression.text === "caller") return hand("session-caller");
  if (
    sessionDecl.expression.text !== "tenantCaller" ||
    sessionDecl.arguments.length !== 0 ||
    awaitedSession
  )
    return hand("session-helper", `${sessionDecl.expression.text}()`);
  const aName = first.declarationList.declarations[0].name.text;
  const rest = body.slice(1);
  if (!rest.length) return hand("ends-wrong");

  // ---- the end: one replay or one transaction
  const last = rest.at(-1);
  let endExpr = null;
  if (ts.isReturnStatement(last) && last.expression) {
    endExpr = unwrap(ts, last.expression);
    if (ts.isAwaitExpression(endExpr)) endExpr = unwrap(ts, endExpr.expression);
  }
  const endName =
    endExpr && ts.isCallExpression(endExpr) && ts.isIdentifier(endExpr.expression)
      ? endExpr.expression.text
      : null;
  const isAction = endName === "idempotent";

  // transaction helpers: exactly the one we recognise
  const txCalls = callsNamed(ts, inner, TX_HELPERS);
  if (txCalls.length === 0 && !isAction)
    return hand(endName ? "ends-helper" : "ends-wrong", endName ? `${endName}(...)` : null);
  if (txCalls.length !== 1 || txCalls[0].expression.text !== "withTenant") {
    const other = txCalls.find((c) => c.expression.text !== "withTenant");
    return hand("multi-tx", other ? other.expression.text : `${txCalls.length} transactions`);
  }

  // ---- a read, or a write
  if (!isAction && method !== "GET") return hand("write-not-action");
  if (isAction && method === "GET") return hand("read-writes");
  let pre = rest.slice(0, -1);
  let finishNodes = null; // statements after the transaction (and the audit line): `finish`
  let afterCommitNodes = null; // statements between the commit and the audit line: `afterCommit`

  // permission calls in the whole body: at most the one we hoist
  const permCalls = callsNamed(ts, inner, new Set(["requirePermission"]));
  const isPermStmt = (st) =>
    ts.isExpressionStatement(st) &&
    ts.isCallExpression(unwrap(ts, st.expression)) &&
    ts.isIdentifier(unwrap(ts, st.expression).expression) &&
    unwrap(ts, st.expression).expression.text === "requirePermission";

  let txStmtInfo; // { orm, cb }
  let idem = null;
  let replayStmts = [];
  let permStmt = null;
  let permInReplay = false;

  const readTx = (expr) => {
    // withTenant(<await getOrm() | orm>, a, async (em) => ...)
    const c = unwrap(ts, expr);
    if (
      !ts.isCallExpression(c) ||
      !ts.isIdentifier(c.expression) ||
      c.expression.text !== "withTenant" ||
      c.arguments.length !== 3
    )
      return null;
    const [o1, o2, o3] = c.arguments;
    const ormArg = unwrap(ts, o1);
    let ormVar = null;
    const isGetOrm = (n) => {
      const u = unwrap(ts, n);
      const x = ts.isAwaitExpression(u) ? unwrap(ts, u.expression) : null;
      return (
        x &&
        ts.isCallExpression(x) &&
        ts.isIdentifier(x.expression) &&
        x.expression.text === "getOrm" &&
        x.arguments.length === 0
      );
    };
    if (isGetOrm(ormArg)) ormVar = null;
    else if (ts.isIdentifier(ormArg)) ormVar = ormArg.text;
    else return null;
    const a2 = unwrap(ts, o2);
    if (!ts.isIdentifier(a2) || a2.text !== aName) return null;
    const cb = unwrap(ts, o3);
    if (
      !ts.isArrowFunction(cb) ||
      !cb.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ||
      cb.parameters.length !== 1 ||
      !ts.isIdentifier(cb.parameters[0].name) ||
      cb.parameters[0].type ||
      cb.parameters[0].initializer
    )
      return null;
    return { ormVar, cb, emName: cb.parameters[0].name.text, isGetOrm };
  };
  const dropOrmVar = (stmts, ormVar, isGetOrm) => {
    if (ormVar === null) return stmts;
    const i = stmts.findIndex(
      (st) =>
        ts.isVariableStatement(st) &&
        st.declarationList.declarations.length === 1 &&
        ts.isIdentifier(st.declarationList.declarations[0].name) &&
        st.declarationList.declarations[0].name.text === ormVar &&
        st.declarationList.declarations[0].initializer &&
        isGetOrm(st.declarationList.declarations[0].initializer),
    );
    return i < 0 ? null : stmts.filter((_, k) => k !== i);
  };

  let audit = null; // { action, props: [text], statement }
  let outName = null;
  let audited = false;

  if (!isAction) {
    // `return withTenant(...)`, or `const out = await withTenant(...); ...; return x;` (work after the read)
    const qi = rest.findIndex((st) => callsNamed(ts, st, new Set(["withTenant"])).length > 0);
    const qst = rest[qi];
    let qcall;
    if (ts.isReturnStatement(qst) && qi === rest.length - 1 && qst.expression) {
      qcall = unwrap(ts, qst.expression);
      if (ts.isAwaitExpression(qcall)) qcall = unwrap(ts, qcall.expression);
    } else if (
      ts.isVariableStatement(qst) &&
      qst.declarationList.declarations.length === 1 &&
      ts.isIdentifier(qst.declarationList.declarations[0].name) &&
      qst.declarationList.declarations[0].initializer
    ) {
      outName = qst.declarationList.declarations[0].name.text;
      qcall = unwrap(ts, qst.declarationList.declarations[0].initializer);
      if (ts.isAwaitExpression(qcall)) qcall = unwrap(ts, qcall.expression);
      const post = rest.slice(qi + 1);
      if (!post.length || !ts.isReturnStatement(post.at(-1))) return hand("after-tx");
      finishNodes = post;
    } else return hand("tx-shape", "the transaction is not a plain return or a const");
    txStmtInfo = readTx(qcall);
    if (!txStmtInfo) return hand("tx-shape");
    const d = dropOrmVar(rest.slice(0, qi), txStmtInfo.ormVar, txStmtInfo.isGetOrm);
    if (d === null) return hand("tx-shape");
    pre = d;
  } else {
    // idempotent(store, scope, cb)
    if (endExpr.arguments.length !== 3) return hand("idem-args");
    const [s, sc, cbx] = endExpr.arguments;
    const store = unwrap(ts, s);
    if (!ts.isIdentifier(store) || store.text !== "idempotencyStore") return hand("idem-args");
    const scope = unwrap(ts, sc);
    if (!ts.isObjectLiteralExpression(scope)) return hand("idem-args");
    const sp = new Map();
    for (const p of scope.properties) {
      const k = ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) ? p.name.text : null;
      if (k === null) return hand("idem-args");
      sp.set(k, p.initializer);
    }
    if ([...sp.keys()].sort().join(",") !== "actor,key,op,tenant") return hand("idem-args");
    const isAccess = (n, obj, prop) => {
      const u = unwrap(ts, n);
      return (
        ts.isPropertyAccessExpression(u) &&
        ts.isIdentifier(u.expression) &&
        u.expression.text === obj &&
        u.name.text === prop
      );
    };
    if (!isAccess(sp.get("tenant"), aName, "tenantID")) return hand("idem-args");
    const actor = unwrap(ts, sp.get("actor"));
    if (
      !ts.isCallExpression(actor) ||
      !ts.isIdentifier(actor.expression) ||
      actor.expression.text !== "idempotencyActor" ||
      actor.arguments.length !== 1 ||
      !ts.isIdentifier(unwrap(ts, actor.arguments[0])) ||
      unwrap(ts, actor.arguments[0]).text !== aName
    )
      return hand("idem-args");
    // the key: req.idempotencyKey (or a destructured idempotencyKey)
    const key = unwrap(ts, sp.get("key"));
    const keyOk = reqPattern
      ? ts.isIdentifier(key) && key.text === "idempotencyKey"
      : reqName !== null && isAccess(key, reqName, "idempotencyKey");
    if (!keyOk) {
      // a key read from another field is the body-field key; anything else is a different scope
      return hand(
        ts.isPropertyAccessExpression(key) && key.name.text !== "idempotencyKey"
          ? "idem-key-body"
          : "idem-args",
      );
    }
    // the op: a literal, or a template of {req.x}, {a.userID}, {a.tenantID}
    const opNode = unwrap(ts, sp.get("op"));
    let op = null;
    if (ts.isStringLiteral(opNode) || ts.isNoSubstitutionTemplateLiteral(opNode)) op = opNode.text;
    else if (ts.isTemplateExpression(opNode)) {
      let t = opNode.head.text;
      for (const span of opNode.templateSpans) {
        const e = unwrap(ts, span.expression);
        let ph = null;
        if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)) {
          if (
            e.expression.text === aName &&
            (e.name.text === "userID" || e.name.text === "tenantID")
          )
            ph = `a.${e.name.text}`;
          else if (reqName !== null && !reqPattern && e.expression.text === reqName)
            ph = `req.${e.name.text}`;
        } else if (reqPattern && ts.isIdentifier(e) && e.text !== "idempotencyKey")
          ph = `req.${e.text}`;
        if (ph === null) return hand("idem-op");
        t += `{${ph}}${span.literal.text}`;
      }
      op = t;
    } else return hand("idem-op");
    if (
      /[`\\$]/.test(op.replace(OP_PLACEHOLDER, "")) ||
      /[{}]/.test(op.replace(OP_PLACEHOLDER, ""))
    )
      return hand("idem-op", "the text has a brace, a dollar sign, a backtick or a backslash");
    idem = { op };

    const cb = unwrap(ts, cbx);
    if (
      !ts.isArrowFunction(cb) ||
      !cb.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ||
      cb.parameters.length !== 0 ||
      !ts.isBlock(cb.body)
    )
      return hand("idem-args");
    const cs = [...cb.body.statements];

    // find the transaction statement: `const OUT = await withTenant(...)` or `return [await] withTenant(...)`
    const txIndex = cs.findIndex((st) => callsNamed(ts, st, new Set(["withTenant"])).length > 0);
    if (txIndex < 0) return hand("tx-shape");
    const txSt = cs[txIndex];
    let txCall;
    if (
      ts.isVariableStatement(txSt) &&
      txSt.declarationList.declarations.length === 1 &&
      ts.isIdentifier(txSt.declarationList.declarations[0].name) &&
      txSt.declarationList.declarations[0].initializer
    ) {
      outName = txSt.declarationList.declarations[0].name.text;
      txCall = unwrap(ts, txSt.declarationList.declarations[0].initializer);
      if (ts.isAwaitExpression(txCall)) txCall = unwrap(ts, txCall.expression);
    } else if (ts.isReturnStatement(txSt) && txSt.expression) {
      txCall = unwrap(ts, txSt.expression);
      if (ts.isAwaitExpression(txCall)) txCall = unwrap(ts, txCall.expression);
    } else return hand("tx-shape");
    txStmtInfo = readTx(txCall);
    if (!txStmtInfo) return hand("tx-shape");
    const before = dropOrmVar(cs.slice(0, txIndex), txStmtInfo.ormVar, txStmtInfo.isGetOrm);
    if (before === null) return hand("tx-shape");
    const after = cs.slice(txIndex + 1);

    // what follows the transaction
    const recCalls = callsNamed(ts, inner, new Set(["recordAudit"]));
    const sysCalls = callsNamed(ts, inner, new Set(["recordSystemAudit"]));
    if (sysCalls.length) return hand("audit-system");
    if (outName === null) {
      // `return withTenant(...)`: a write that records no audit line
      if (after.length) return hand("after-audit");
      if (recCalls.length) return hand("audit-place");
    } else {
      const isAudit = (st) => {
        if (!ts.isExpressionStatement(st)) return null;
        const e = unwrap(ts, st.expression);
        const c = ts.isAwaitExpression(e) ? unwrap(ts, e.expression) : null;
        return c &&
          ts.isCallExpression(c) &&
          ts.isIdentifier(c.expression) &&
          c.expression.text === "recordAudit"
          ? c
          : null;
      };
      const ai = after.findIndex((st) => isAudit(st));
      const isReturnOut = (st) =>
        ts.isReturnStatement(st) &&
        st.expression &&
        ts.isIdentifier(unwrap(ts, st.expression)) &&
        unwrap(ts, st.expression).text === outName;
      if (ai < 0) {
        // no audit line: the transaction's result is returned, or `finish` answers (audit null)
        if (recCalls.length) return hand("audit-place");
        if (!after.length || !ts.isReturnStatement(after.at(-1))) return hand("after-audit");
        if (!(after.length === 1 && isReturnOut(after[0]))) finishNodes = after;
      } else {
        const post = after.slice(ai + 1);
        if (!post.length || !ts.isReturnStatement(post.at(-1))) return hand("after-audit");
        if (ai > 0) afterCommitNodes = after.slice(0, ai);
        if (!(post.length === 1 && isReturnOut(post[0]))) finishNodes = post;
        if (recCalls.length !== 1) return hand("audit-place");
        const c = isAudit(after[ai]);
        const [a1, a2, a3] = c.arguments;
        const u1 = a1 && unwrap(ts, a1);
        const u2 = a2 && unwrap(ts, a2);
        const u3 = a3 && unwrap(ts, a3);
        if (
          c.arguments.length !== 3 ||
          !ts.isIdentifier(u1) ||
          u1.text !== aName ||
          !isAccess(u2, aName, "tenantID") ||
          !ts.isObjectLiteralExpression(u3)
        )
          return hand("audit-shape");
        let action = null;
        let keyOk2 = false;
        const props = [];
        for (const p of u3.properties) {
          const k =
            ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
              ? p.name.text
              : null;
          if (k === "action") {
            action = str(p.initializer);
            if (action === null) return hand("audit-shape", "the action is not a literal");
          } else if (k === "idempotencyKey") {
            const v = unwrap(ts, p.initializer);
            keyOk2 = reqPattern
              ? ts.isIdentifier(v) && v.text === "idempotencyKey"
              : reqName !== null && isAccess(v, reqName, "idempotencyKey");
            if (!keyOk2) return hand("audit-shape", "the audit key is not the request's key");
          } else props.push(sf.text.slice(p.getFullStart(), p.end).trim());
        }
        if (action === null) return hand("audit-shape", "no action");
        if (!keyOk2) return hand("audit-shape", "no idempotencyKey");
        audit = { action, props, node: u3 };
        audited = true;
      }
    }
    replayStmts = before;
    // a permission check inside the replay, at the top level of it
    const pi = replayStmts.findIndex((st) => isPermStmt(st));
    if (pi >= 0) {
      permStmt = replayStmts[pi];
      permInReplay = true;
      replayStmts = replayStmts.filter((_, k) => k !== pi);
    }
  }

  // ---- the permission
  const emName = txStmtInfo.emName;
  // inside the transaction's first statement (read or write): `requirePermission` first in the callback
  const txBlock = ts.isBlock(txStmtInfo.cb.body) ? txStmtInfo.cb.body : null;
  let txStatements = txBlock ? [...txBlock.statements] : null;
  let permInTx = null;
  if (txStatements && txStatements.length && isPermStmt(txStatements[0]) && permStmt === null) {
    permInTx = txStatements[0];
  }
  const permTop = pre.findIndex((st) => isPermStmt(st));
  let z0 = [];
  let z1 = pre;
  let permission = "member";
  let movesBeforeReplay = false;
  let permNode = null;
  if (permTop >= 0) {
    permNode = unwrap(ts, pre[permTop].expression);
    z0 = pre.slice(0, permTop);
    z1 = pre.slice(permTop + 1);
    permStmt = pre[permTop];
  } else if (permStmt) permNode = unwrap(ts, permStmt.expression);
  else if (permInTx) {
    permNode = unwrap(ts, permInTx.expression);
    permStmt = permInTx;
  }
  if (permCalls.length > 1) return hand("perm-place");
  if (permCalls.length === 1) {
    if (!permNode || permNode !== permCalls[0]) {
      // a requirePermission that is not the plain statement we hoist
      return hand("perm-place");
    }
    const [p1, p2, p3] = permNode.arguments;
    if (
      permNode.arguments.length !== 3 ||
      !p1 ||
      !ts.isIdentifier(unwrap(ts, p1)) ||
      unwrap(ts, p1).text !== aName
    )
      return hand("perm-helper");
    const k = str(p2);
    if (k === null) return hand("perm-key");
    if (!p3 || unwrap(ts, p3).kind !== ts.SyntaxKind.NullKeyword) return hand("perm-scope");
    permission = k;
    movesBeforeReplay = isAction && (permInReplay || permInTx !== null);
    if (permInTx) {
      // hoisted out of the transaction body: the body loses its first statement
      txStatements = txStatements.slice(1);
    }
  } else {
    // no requirePermission call: "member". A helper that checks one is a different thing.
    const src = ctx.permissionSource();
    if (src === "helper" || src === "dynamic") return hand("perm-helper");
  }
  if (z0.length && z1.length) return hand("zones-both");

  // ---- the zones: what moves into prepare, before and the handler
  const prepNodes = z0.length ? z0 : z1;
  const phase = z0.length ? "beforePermission" : undefined;
  for (const [zone, list] of [
    ["prepare", prepNodes],
    ["before", replayStmts],
  ]) {
    for (const st of list) {
      if (topReturns(ts, st).length) return hand("early-return");
    }
    const d = declaredIn(ts, list);
    if (d.bad.length) return hand("local-decl", d.bad.join(", "));
    void zone;
  }
  const prepDecl = declaredIn(ts, prepNodes).names;
  const beforeDecl = declaredIn(ts, replayStmts).names;
  const handlerNodes = [
    ...(txBlock ? txStatements : [txStmtInfo.cb.body]),
    ...(audit ? [audit.node] : []),
  ];
  const used = (names, nodes) => names.filter((n) => nodes.some((x) => usesName(ts, x, n)));
  const prepUsed = used(prepDecl, handlerNodes);
  const beforeUsed = used(beforeDecl, handlerNodes);
  if (used(prepDecl, replayStmts).length) return hand("replay-uses-prepared");
  // shadowing: a name the body declares at its top level that the handler's parameters also bind
  const bodyDecl = txBlock ? declaredIn(ts, txStatements).names : [];
  const bound = [...prepUsed, ...beforeUsed, aName, emName, reqName].filter(Boolean);
  if (bodyDecl.some((n) => bound.includes(n))) return hand("shadow");
  // work after the transaction: it sees the result, the session and the request, nothing computed before
  const afterLists = [afterCommitNodes ?? [], finishNodes ?? []];
  for (const st of afterLists[0]) if (topReturns(ts, st).length) return hand("early-return");
  for (const st of [...afterLists[0], ...afterLists[1]]) {
    if ([...prepDecl, ...beforeDecl].some((n) => usesName(ts, st, n)))
      return hand("after-uses-prepared");
  }
  if (afterLists[0].length && afterLists[1].length) {
    const commitNames = declaredIn(ts, afterLists[0]);
    if (commitNames.bad.length) return hand("local-decl", commitNames.bad.join(", "));
    if (commitNames.names.some((n) => afterLists[1].some((st) => usesName(ts, st, n))))
      return hand("after-uses-prepared");
  }
  for (const list of afterLists) {
    const d = declaredIn(ts, list);
    if (d.bad.length) return hand("local-decl", d.bad.join(", "));
  }
  const reqNamesAll = reqPattern ? reqPatternNames : reqName ? [reqName] : [];
  const afterPlan = (nodes, fnName) => ({
    name: fnName,
    nodes,
    outName,
    async: nodes.some((n) => hasAwait(ts, n)),
    caller: nodes.some((n) => usesName(ts, n, aName)),
    request: reqNamesAll.some((n) => nodes.some((x) => usesName(ts, x, n))),
  });

  // ---- the types the request and response use
  const typeImports = [];
  const localTypes = [];
  const names = new Set();
  for (const t of [reqText, resText]) {
    if (t === null) continue;
    const r = readTypeText(ts, t);
    for (const n of r.names) names.add(n);
  }
  const fromImport = new Map();
  for (const n of [...names].sort()) {
    if (GLOBAL_TYPES.has(n) || n === "Idem") continue;
    const imp = ctx.imports.get(n);
    if (imp) {
      if (imp.kind !== "named" || imp.alias) return hand("type-unresolved", n);
      const spec = imp.spec;
      let from = spec;
      if (spec.startsWith(".")) {
        const j = posix.normalize(
          posix.join(posix.dirname(ctx.rel) === "." ? "" : posix.dirname(ctx.rel), spec),
        );
        from =
          j === ".." || j.startsWith("../")
            ? j
            : `../../../../scripts/codemod/codemods/to-declaration.script${j}`;
      }
      if (!fromImport.has(from)) fromImport.set(from, []);
      fromImport.get(from).push(n);
    } else if (ctx.locals.types.has(n)) {
      localTypes.push(n);
    } else return hand("type-unresolved", n);
  }
  for (const [from, ns] of fromImport) typeImports.push({ from, names: ns.sort() });
  if (localTypes.length)
    typeImports.push({ from: ctx.moduleOf, names: localTypes.sort(), local: true });

  const takenNames = new Set(ctx.locals.all);
  const H = `${name}Handler`;
  const Fn = `finish${name[0].toUpperCase()}${name.slice(1)}`;
  const Cn = `afterCommit${name[0].toUpperCase()}${name.slice(1)}`;
  const Pn = `prepare${name[0].toUpperCase()}${name.slice(1)}`;
  const Bn = `before${name[0].toUpperCase()}${name.slice(1)}`;
  const wantPrepare = prepNodes.length > 0;
  const wantBefore = replayStmts.length > 0;
  if (
    takenNames.has(H) ||
    (wantPrepare && takenNames.has(Pn)) ||
    (wantBefore && takenNames.has(Bn)) ||
    (finishNodes && takenNames.has(Fn)) ||
    (afterCommitNodes && takenNames.has(Cn))
  )
    return hand("collision");

  // helpers named require... / assert... that stay in the body: a "member" endpoint that calls one has a
  // rule the catalogue cannot see as a permission, so the plan names them for a person to read
  const guards = new Set();
  for (const n of [
    ...prepNodes,
    ...replayStmts,
    ...handlerNodes,
    ...(finishNodes ?? []),
    ...(afterCommitNodes ?? []),
  ])
    (function walk(x) {
      if (
        ts.isCallExpression(x) &&
        ts.isIdentifier(x.expression) &&
        /^(require|assert)[A-Z]/.test(x.expression.text) &&
        x.expression.text !== "requirePermission"
      )
        guards.add(x.expression.text);
      ts.forEachChild(x, walk);
    })(n);

  const { doc, start } = docOf(ts, sf, stmt);
  return {
    status: "declared",
    reason: null,
    plan: {
      kind: isAction ? "action" : "query",
      name,
      doc,
      docStart: start,
      stmtEnd: stmt.end,
      http: { method, path, ...(tags ? { tags } : {}) },
      permission,
      movesBeforeReplay,
      idempotency: idem,
      auditAction: isAction ? (audited ? audit.action : null) : undefined,
      auditProps: audit?.props ?? null,
      reqText,
      reqName,
      reqPattern,
      reqPatternNames,
      resText,
      aName,
      emName,
      outName,
      prepare: wantPrepare
        ? {
            name: Pn,
            nodes: prepNodes,
            phase,
            used: prepUsed,
            caller: prepNodes.some((n) => usesName(ts, n, aName)),
            async: prepNodes.some((n) => hasAwait(ts, n)),
          }
        : null,
      before: wantBefore ? { name: Bn, nodes: replayStmts, used: beforeUsed } : null,
      guards: [...guards].sort(),
      handlerName: H,
      finish: finishNodes ? afterPlan(finishNodes, Fn) : null,
      afterCommit: afterCommitNodes ? afterPlan(afterCommitNodes, Cn) : null,
      tx: {
        cb: txStmtInfo.cb,
        block: txBlock,
        statements: txStatements,
      },
      typeImports,
      localTypes,
      sf,
    },
  };
}
