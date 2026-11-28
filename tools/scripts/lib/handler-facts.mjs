// What an endpoint's handler does, read from source with the TypeScript parser (no type checker,
// so it is light): the permissions it requires, the audit actions it records, whether it runs
// inside `idempotent(...)`, whether it announces a live change. Used by the action catalogue (F1).
//
// It follows calls into functions of the same file and of relatively imported files, to a fixed
// depth, because most handlers delegate ("createBookingCore", "requireStaff").
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { createOrgGuardReader, ORG_PERMISSION_PREFIX } from "./org-guard-facts.mjs";

/** The repository's TypeScript (the one the API inventory uses). */
export function loadTypeScript(root) {
  for (const from of ["tests/e2e/package.json", "services/package.json", "package.json"]) {
    try {
      return createRequire(join(root, from))("typescript");
    } catch {}
  }
  throw new Error("typescript is not installed: run `pnpm install` first");
}

const API_CALLEES = new Set(["api", "api.raw", "api.streamIn", "api.streamOut", "api.streamInOut"]);
const MAX_DEPTH = 4;

/**
 * Helpers that admit a caller by the NAME of a role it holds, not by a permission on a node:
 * a branch-scoped owner or admin passes them as if it held the whole academy (role-gate sweep,
 * 28 Nov). The catalogue lists each one a handler reaches as `roleGates`; the role-gate guard
 * (tools/scripts/role-gate-guard.mjs) refuses a write whose only gate is one of them.
 */
export const ROLE_GATE_HELPERS = new Set([
  "holdsRole",
  "seesAll",
  "seesAcademyGrants",
  "isAcademyOwner",
  "organizationAdmin",
  "ownerOrAdmin",
  "isOwnerOrAdmin",
  "isOwnerOrAdminOn",
  "hasRoleOn",
]);

/**
 * The role names a raw `x.role === "<name>"` compares against: every iam role
 * (packages/academorix/iam/src/roles.ts, `ACADEMORIX_ROLES`), the domain spellings that map onto
 * them (`parent_guardian`, `staff`) and the organization roles (owner, admin, viewer). The
 * catalogue test keeps it in step with roles.ts.
 */
export const ROLE_NAMES = new Set([
  "owner",
  "admin",
  "branch_manager",
  "front_desk",
  "finance",
  "head_coach",
  "coach",
  "dsl",
  "guardian",
  "parent_guardian",
  "athlete",
  "medical",
  "viewer",
  "staff",
]);

/** Calls that ask a permission, not a role name (see `asksPermission`). */
const PERMISSION_CALLS = new Set([
  "can",
  "requirePermission",
  "requireOn",
  "allowedOn",
  "holdsAsStaff",
  "resolvePermissions",
  "mayHave",
  "requireOrgPermission",
]);

/** The fact a raw role comparison is listed under in `roleGates`. */
export const RAW_ROLE_COMPARISON = "role ===";

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (set) => [...set].sort(byCodePoint);

/**
 * A reader over a set of source files. `read(path)` returns the text or undefined; the default
 * reads the disk. Parsed files are cached for the life of the reader.
 */
export function createFactsReader(ts, { read } = {}) {
  const readText =
    read ??
    ((p) => {
      try {
        return readFileSync(p, "utf8");
      } catch {
        return undefined;
      }
    });
  const exists = read ? (p) => read(p) !== undefined : existsSync;
  const cache = new Map();
  // The organization guard (lib/org-guard-facts.mjs): `org:<action>`, proven like a roster guard.
  const orgGuards = createOrgGuardReader(ts, { read });

  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const text = readText(file);
    if (text === undefined) {
      cache.set(file, null);
      return null;
    }
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const functions = new Map(); // local name -> function-like node
    const imports = new Map(); // local name -> { file, name }
    const apiCalls = new Map(); // 1-based line -> call node
    const constants = new Map(); // top-level `const X = "literal"` -> the literal
    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name) functions.set(st.name.text, st);
      else if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (!ts.isIdentifier(d.name) || !d.initializer) continue;
          if (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))
            functions.set(d.name.text, d.initializer);
          else {
            const init = unwrap(d.initializer);
            if (ts.isStringLiteralLike(init)) constants.set(d.name.text, init.text);
          }
        }
      } else if (
        ts.isImportDeclaration(st) &&
        ts.isStringLiteral(st.moduleSpecifier) &&
        st.moduleSpecifier.text.startsWith(".") &&
        st.importClause &&
        !st.importClause.isTypeOnly
      ) {
        const target = resolveRelative(file, st.moduleSpecifier.text);
        const named = st.importClause.namedBindings;
        if (target && named && ts.isNamedImports(named)) {
          for (const el of named.elements) {
            if (el.isTypeOnly) continue;
            imports.set(el.name.text, { file: target, name: (el.propertyName ?? el.name).text });
          }
        }
      }
    }
    const visit = (node) => {
      if (ts.isCallExpression(node) && API_CALLEES.has(node.expression.getText(sf))) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        apiCalls.set(line + 1, node);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    const entry = { sf, functions, imports, apiCalls, constants };
    cache.set(file, entry);
    return entry;
  }

  function resolveRelative(fromFile, spec) {
    const base = resolve(dirname(fromFile), spec);
    for (const c of [`${base}.ts`, join(base, "index.ts")]) if (exists(c)) return c;
    return null;
  }

  /** Strip `x as T`, `x satisfies T`, `(x)` and `x!`. */
  function unwrap(node) {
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

  /**
   * The string literals an expression can be: a literal, a top-level constant (local or
   * imported), a parameter bound to a literal at the call site, or either arm of `a ? b : c`.
   * An empty list means it could not be read.
   */
  function literalsOf(file, node, bindings) {
    const n = unwrap(node);
    if (!n) return [];
    if (ts.isStringLiteralLike(n)) return [n.text];
    if (ts.isConditionalExpression(n)) {
      const a = literalsOf(file, n.whenTrue, bindings);
      const b = literalsOf(file, n.whenFalse, bindings);
      return a.length && b.length ? [...a, ...b] : [];
    }
    if (ts.isIdentifier(n)) {
      if (bindings?.has(n.text)) return bindings.get(n.text);
      const entry = load(file);
      if (entry?.constants.has(n.text)) return [entry.constants.get(n.text)];
      const imported = entry?.imports.get(n.text);
      const value = imported && load(imported.file)?.constants.get(imported.name);
      if (value !== undefined) return [value];
    }
    return [];
  }

  /** Parameter name -> literals, for the arguments of `call` that can be read. */
  function bind(file, fn, call, bindings) {
    const next = new Map();
    (fn.parameters ?? []).forEach((p, i) => {
      if (!ts.isIdentifier(p.name) || !call.arguments[i]) return;
      const values = literalsOf(file, call.arguments[i], bindings);
      if (values.length) next.set(p.name.text, values);
    });
    return next;
  }
  const bindingKey = (b) => JSON.stringify([...b].sort(([x], [y]) => byCodePoint(x, y)));

  function auditActions(file, call, out, bindings) {
    for (const arg of call.arguments) {
      if (!ts.isObjectLiteralExpression(arg)) continue;
      for (const p of arg.properties) {
        if (!ts.isPropertyAssignment(p) || p.name.getText() !== "action") continue;
        const values = literalsOf(file, p.initializer, bindings);
        for (const v of values) out.audit.add(v);
        if (!values.length) out.dynamicAudit = true;
      }
    }
  }

  /**
   * Whether `call` is `<promise>.catch(handler)` with a handler that lets a refusal go: one that
   * never throws (`() => null`, `() => undefined`, `(e) => { log(e); }`), or one that cannot be
   * read here. A refusal inside the promise then ends as a value, so a check in it is no gate.
   */
  function swallowsRefusal(file, call) {
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "catch") return false;
    const handler = unwrap(call.arguments[0]);
    if (!handler) return false;
    let fn = handler;
    if (ts.isIdentifier(handler)) fn = load(file)?.functions.get(handler.text);
    if (
      !fn ||
      !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn))
    )
      return true;
    let throws = false;
    const find = (n) => {
      if (throws) return;
      if (ts.isThrowStatement(n)) throws = true;
      else if (n === fn || !ts.isFunctionLike(n)) ts.forEachChild(n, find);
    };
    find(fn);
    return !throws;
  }

  /**
   * Whether a helper's own body asks a permission (`can`, `resolvePermissions(…).has`,
   * `requirePermission`…): a helper that only shares a role-gate name, such as competition's
   * `seesAll` (teams.view or competitions.manage, unconditionally), is no role-name gate.
   */
  function asksPermission(fn) {
    let found = false;
    const find = (n) => {
      if (found) return;
      if (ts.isCallExpression(n)) {
        const callee = n.expression;
        const name = ts.isIdentifier(callee)
          ? callee.text
          : ts.isPropertyAccessExpression(callee)
            ? callee.name.text
            : "";
        if (PERMISSION_CALLS.has(name)) found = true;
      }
      ts.forEachChild(n, find);
    };
    find(fn);
    return found;
  }

  /** `g.role`, `role`, `member.orgRole`: an expression that names a role. */
  function namesRole(node) {
    const n = unwrap(node);
    if (!n) return false;
    const last = ts.isPropertyAccessExpression(n) ? n.name.text : ts.isIdentifier(n) ? n.text : "";
    return last === "role" || last.endsWith("Role");
  }

  /**
   * Whether `n` reads the CALLER's grants: the role side's text names `grants`
   * (`a.grants[0].role`), or `n` sits in a callback handed to a method of something ending in
   * `grants` (`a.grants.some((g) => g.role === "owner")`). A role compared on any other record (a
   * member being changed, a report's audience, a directory group) is data, not a gate.
   */
  function readsCallerGrants(n, roleSide) {
    if (/\bgrants\b/.test(roleSide.getText())) return true;
    for (let p = n.parent; p; p = p.parent) {
      if (!ts.isArrowFunction(p) && !ts.isFunctionExpression(p)) continue;
      const call = p.parent;
      return Boolean(
        call &&
        ts.isCallExpression(call) &&
        call.arguments.includes(p) &&
        ts.isPropertyAccessExpression(call.expression) &&
        /\bgrants$/.test(unwrap(call.expression.expression)?.getText() ?? ""),
      );
    }
    return false;
  }

  /**
   * A raw role comparison on the caller's grants: `a.grants.some((g) => g.role === "owner")` (or
   * `!==`, either side), or `a.grants.some((g) => ["owner", "admin"].includes(g.role))`, with a
   * name in ROLE_NAMES.
   */
  function isRawRoleComparison(file, n, bindings) {
    if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken.kind;
      const K = ts.SyntaxKind;
      if (
        op !== K.EqualsEqualsEqualsToken &&
        op !== K.ExclamationEqualsEqualsToken &&
        op !== K.EqualsEqualsToken &&
        op !== K.ExclamationEqualsToken
      )
        return false;
      const roleLiteral = (side) => literalsOf(file, side, bindings).some((v) => ROLE_NAMES.has(v));
      if (namesRole(n.left) && roleLiteral(n.right)) return readsCallerGrants(n, n.left);
      if (namesRole(n.right) && roleLiteral(n.left)) return readsCallerGrants(n, n.right);
      return false;
    }
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      (n.expression.name.text === "includes" || n.expression.name.text === "has") &&
      n.arguments.length === 1 &&
      namesRole(n.arguments[0])
    ) {
      const receiver = unwrap(n.expression.expression);
      return Boolean(
        receiver &&
        ts.isArrayLiteralExpression(receiver) &&
        receiver.elements.some((el) =>
          literalsOf(file, el, bindings).some((v) => ROLE_NAMES.has(v)),
        ) &&
        readsCallerGrants(n, n.arguments[0]),
      );
    }
    return false;
  }

  /** `!x`: the call is asked in the negative, as in `if (!can(a, "x")) throw …`. */
  const negated = (n) =>
    ts.isPrefixUnaryExpression(n.parent) && n.parent.operator === ts.SyntaxKind.ExclamationToken;

  /**
   * `if (!x(…)) throw …` (or `if (… || !x(…)) throw …`): the call asked in the negative refuses the
   * request. Stricter than `negated`, which `can` keeps: `if (!onCoachPath(a)) return null` picks a
   * path (the family one may still admit the caller), it refuses nothing.
   */
  function refuses(n) {
    if (!negated(n)) return false;
    let x = n.parent;
    while (
      x.parent &&
      (ts.isParenthesizedExpression(x.parent) ||
        (ts.isBinaryExpression(x.parent) &&
          x.parent.operatorToken.kind === ts.SyntaxKind.BarBarToken))
    )
      x = x.parent;
    const st = x.parent;
    if (!st || !ts.isIfStatement(st) || st.expression !== x) return false;
    const then = st.thenStatement;
    if (ts.isThrowStatement(then)) return true;
    return (
      ts.isBlock(then) &&
      then.statements.some((t) => ts.isThrowStatement(t)) &&
      !then.statements.some((t) => ts.isReturnStatement(t))
    );
  }

  /**
   * Whether `n` is what the predicate helper `fn` answers: `fn` has an expression body or one
   * `return`, and `n` is that value or one arm of an `&&` in it. A helper asked as `!fn(…)` then
   * refuses whenever `n` is false, so a permission asked at `n` gates (competition's
   * `canManage = (a) => resolvePermissions(…).mayHave("competitions.manage")`). An `||` in it is an
   * either-of (neither key alone is required) and several returns are several answers: both stay
   * checks.
   */
  function answerOf(fn, n) {
    if (
      !fn ||
      !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn))
    )
      return false;
    let value;
    if (ts.isArrowFunction(fn) && !ts.isBlock(fn.body)) value = fn.body;
    else if (fn.body) {
      const returns = [];
      const find = (x) => {
        if (ts.isReturnStatement(x)) returns.push(x);
        else if (!ts.isFunctionLike(x)) ts.forEachChild(x, find);
      };
      ts.forEachChild(fn.body, find);
      if (returns.length !== 1 || !returns[0].expression) return false;
      value = returns[0].expression;
    }
    for (let x = n; x; x = x.parent) {
      if (x === value) return true;
      const p = x.parent;
      if (
        !p ||
        !(
          ts.isParenthesizedExpression(p) ||
          (ts.isBinaryExpression(p) &&
            p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
        )
      )
        return false;
    }
    return false;
  }

  /**
   * Whether `expr` is a resolved permission set: `resolvePermissions(…)` (@academorix/iam), or a
   * name declared in an enclosing block as one (`const p = resolvePermissions(…)`). Its `.has(k)`
   * (unconditionally) and `.mayHave(k)` (unconditionally or on own teams) ask the key k.
   */
  function isPermissionSet(expr) {
    const e = unwrap(expr);
    if (!e) return false;
    const resolves = (x) => {
      const u = unwrap(x);
      return Boolean(
        u &&
        ts.isCallExpression(u) &&
        ts.isIdentifier(u.expression) &&
        u.expression.text === "resolvePermissions",
      );
    };
    if (resolves(e)) return true;
    if (!ts.isIdentifier(e)) return false;
    for (let p = e.parent; p; p = p.parent) {
      if (!ts.isBlock(p) && !ts.isSourceFile(p)) continue;
      for (const st of p.statements) {
        if (!ts.isVariableStatement(st)) continue;
        for (const d of st.declarationList.declarations)
          if (ts.isIdentifier(d.name) && d.name.text === e.text) return resolves(d.initializer);
      }
    }
    return false;
  }

  /**
   * Walk `node` for the facts. `swallowed` is set below a `.catch(…)` that lets a refusal go
   * (`swallowsRefusal`): there a permission is only a check (a fallback runs when it is refused) and
   * a require/assert helper is no guard. `refusing` is set when `node` is a predicate helper asked
   * in a refusal (`if (!helper(…)) throw …`): what it answers (`answerOf`) then gates.
   */
  function collect(
    file,
    node,
    out,
    depth,
    seen,
    bindings = new Map(),
    swallowed = false,
    refusing = false,
  ) {
    const entry = load(file);
    if (!entry || !node) return;
    const gateOrCheck = (key) =>
      swallowed
        ? out.checks.add(key)
        : (depth === 0 ? out.required : out.requiredViaHelper).add(key);
    // What a refused helper answers gates; so does a `can` asked in the negative (`negated`), and a
    // permission set's key or a helper asked in a refusal (`refuses`).
    const answers = (n) => refusing && answerOf(node, n);
    const gates = (n) => negated(n) || answers(n);
    const refused = (n) => refuses(n) || answers(n);
    const walk = (n) => {
      if (ts.isCallExpression(n) && swallowsRefusal(file, n)) {
        // `x(…).catch(() => null)`: the receiver is walked as swallowed, the handler as it is.
        collect(file, n.expression.expression, out, depth, seen, bindings, true, refusing);
        for (const arg of n.arguments) walk(arg);
        return;
      }
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        (n.expression.name.text === "has" || n.expression.name.text === "mayHave") &&
        isPermissionSet(n.expression.expression)
      ) {
        // `resolvePermissions(…).mayHave("x")`: a gate when it refuses, else a check.
        const gate = refused(n);
        for (const key of literalsOf(file, n.arguments[0], bindings)) {
          if (gate) gateOrCheck(key);
          else out.checks.add(key);
        }
      }
      if (isRawRoleComparison(file, n, bindings)) out.roleGates.add(RAW_ROLE_COMPARISON);
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const name = n.expression.text;
        if (name === "requirePermission" || name === "requireOn") {
          const keys = literalsOf(file, n.arguments[1], bindings);
          for (const key of keys) gateOrCheck(key);
          if (!keys.length) out.dynamicPermission = true;
        } else if (name === "can" || name === "holdsAsStaff" || name === "allowedOn") {
          // `if (!can(a, "x")) throw …` is a gate; a bare `can(…)` only fills a flag. The same for
          // `holdsAsStaff(a, "x")` (lib/authz.ts): `can` anywhere in the academy, or the key on the
          // caller's own teams (a coach's `own-teams` grant); and for `allowedOn(a, "x", object)`
          // (lib/relations.ts), the key on one object (`requireOn` is its gate, like
          // `requirePermission`).
          const gate = gates(n);
          for (const key of literalsOf(file, n.arguments[1], bindings)) {
            if (gate) gateOrCheck(key);
            else out.checks.add(key);
          }
        } else if (name === "recordAudit" || name === "recordSystemAudit") {
          auditActions(file, n, out, bindings);
          if (name === "recordSystemAudit") out.systemAudit = true;
        } else if (name === "idempotent") out.idempotent = true;
        else if (name === "tenantCaller") out.callers.add("tenant");
        else if (name === "caller") out.callers.add("caller");
        else if (name === "guard") out.guard = true;
        else if (name === "announce" || name === "recordChange" || name === "memberChange")
          out.live = true;
        else if (name === "assertPlanFeature" || name === "assertApp") {
          for (const key of literalsOf(file, n.arguments.at(-1), bindings))
            out.planFeatures.add(key);
        } else {
          const local = entry.functions.get(name);
          const imported = entry.imports.get(name);
          const targetFile = local ? file : imported?.file;
          const target = local ?? (imported && load(imported.file)?.functions.get(imported.name));
          if (ROLE_GATE_HELPERS.has(name) && !(target && asksPermission(target)))
            out.roleGates.add(name);
          if (/^(require|assert)[A-Z]/.test(name) && !swallowed) out.guards.add(name);
          if (depth < MAX_DEPTH) {
            if (target) {
              const next = bind(file, target, n, bindings);
              const asked = refused(n);
              const id = `${targetFile}:${target.pos}:${bindingKey(next)}:${swallowed}:${asked}`;
              if (!seen.has(id)) {
                seen.add(id);
                collect(targetFile, target, out, depth + 1, seen, next, swallowed, asked);
              }
            }
          }
        }
      }
      ts.forEachChild(n, walk);
    };
    walk(node);
  }

  /**
   * Facts for the `api(...)` call that starts at `line` of `file`; null when no such call.
   * `requestType` is the text of the handler's first parameter type, when it is written inline.
   */
  function factsAt(file, line) {
    const entry = load(file);
    const call = entry?.apiCalls.get(line);
    if (!call) return null;
    let handler = call.arguments[1];
    let handlerName;
    let handlerFile = file;
    if (handler && ts.isIdentifier(handler)) {
      handlerName = handler.text;
      const imported = entry.imports.get(handler.text);
      handler = entry.functions.get(handler.text) ?? null;
      if (!handler && imported) {
        handler = load(imported.file)?.functions.get(imported.name) ?? null;
        if (handler) handlerFile = imported.file;
      }
    }
    const out = {
      required: new Set(),
      requiredViaHelper: new Set(),
      checks: new Set(),
      audit: new Set(),
      guards: new Set(),
      roleGates: new Set(),
      callers: new Set(),
      planFeatures: new Set(),
      idempotent: false,
      guard: false,
      live: false,
      systemAudit: false,
      dynamicPermission: false,
      dynamicAudit: false,
    };
    if (handler) collect(handlerFile, handler, out, 0, new Set());
    const param = handler?.parameters?.[0];
    const requestType = param?.type
      ? param.type.getText(load(handlerFile).sf).replace(/\s+/g, " ")
      : null;
    const org = handler ? orgGuards.orgGuardOf(handlerFile, handler) : null;
    const permission = sorted(
      new Set([
        ...out.required,
        ...out.requiredViaHelper,
        ...(org ? [`${ORG_PERMISSION_PREFIX}${org.action}`] : []),
      ]),
    );
    const permissionSource = out.required.size
      ? "literal"
      : out.requiredViaHelper.size
        ? "helper"
        : out.dynamicPermission
          ? "dynamic"
          : out.checks.size
            ? "check"
            : org
              ? "org"
              : "none";
    return {
      handlerResolved: Boolean(handler),
      ...(handlerName ? { handlerName } : {}),
      requestType,
      permission,
      permissionSource,
      org,
      permissionChecks: sorted(out.checks).filter((k) => !permission.includes(k)),
      guards: sorted(out.guards),
      roleGates: sorted(out.roleGates),
      audit: sorted(out.audit),
      dynamicAudit: out.dynamicAudit,
      systemAudit: out.systemAudit,
      idempotent: out.idempotent,
      guard: out.guard,
      live: out.live,
      callers: sorted(out.callers),
      planFeatures: sorted(out.planFeatures),
    };
  }

  return { factsAt };
}
