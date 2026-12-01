// What an endpoint's handler does, read from source with the TypeScript parser (no type checker,
// so it is light): the permissions it requires, the audit actions it records, whether it runs
// inside `idempotent(...)`, whether it announces a live change. Used by the action catalogue (F1).
//
// It follows calls into functions of the same file and of relatively imported files, to a fixed
// depth, because most handlers delegate ("createBookingCore", "requireStaff").
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { createOrgGuardReader, ORG_PERMISSION_PREFIX } from "./org-guard-facts.function.mjs";
import { isFollowedSpecifier, resolveImport } from "./resolve-import.function.mjs";

/** The repository's TypeScript (the one the API inventory uses). */
export function loadTypeScript(root) {
  for (const from of ["apps/e2e/package.json", "services/package.json", "package.json"]) {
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
 * (packages/academorix/cli/src/core/scripts/api/role-gate-guard.script.mjs) refuses a write whose only gate is one of them.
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
 * (packages/academorix/iam/src/core/permissions/roles.ts, `ACADEMORIX_ROLES`), the domain spellings that map onto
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
    const namespaces = new Map(); // `import * as ns from "./x"`: ns -> file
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
        isFollowedSpecifier(st.moduleSpecifier.text) &&
        st.importClause &&
        !st.importClause.isTypeOnly
      ) {
        const target = resolveRelative(file, st.moduleSpecifier.text);
        const named = st.importClause.namedBindings;
        if (target && named && ts.isNamespaceImport(named)) namespaces.set(named.name.text, target);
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
    const entry = { sf, functions, imports, namespaces, apiCalls, constants };
    cache.set(file, entry);
    return entry;
  }

  function resolveRelative(fromFile, spec) {
    return resolveImport(fromFile, spec, exists);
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
   * imported), a parameter bound to a literal at the call site, a local `const` bound to one
   * (`const perm = clinical ? "x.edit" : "x.manage"`), or either arm of `a ? b : c`. An empty list
   * means it could not be read.
   */
  function literalsOf(file, node, bindings, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 4) return [];
    if (ts.isStringLiteralLike(n)) return [n.text];
    if (ts.isConditionalExpression(n)) {
      const a = literalsOf(file, n.whenTrue, bindings, depth + 1);
      const b = literalsOf(file, n.whenFalse, bindings, depth + 1);
      return a.length && b.length ? [...a, ...b] : [];
    }
    if (ts.isIdentifier(n)) {
      if (bindings?.has(n.text)) return bindings.get(n.text);
      const entry = load(file);
      if (entry?.constants.has(n.text)) return [entry.constants.get(n.text)];
      const imported = entry?.imports.get(n.text);
      const value = imported && load(imported.file)?.constants.get(imported.name);
      if (value !== undefined) return [value];
      const init = boundFrom(n.text, n);
      if (init && ts.isVariableDeclaration(init.parent) && init.parent.initializer === init)
        return literalsOf(file, init, bindings, depth + 1);
    }
    return [];
  }

  /**
   * Parameter name -> literals, for the arguments of `call` that can be read. A parameter handed
   * `null` / `undefined` (or nothing, or a parameter that was) is recorded under `nullKey(name)`,
   * so a scope it carries reads as "anywhere" (`nullScope`).
   */
  function bind(file, fn, call, bindings) {
    const next = new Map();
    (fn.parameters ?? []).forEach((p, i) => {
      if (!ts.isIdentifier(p.name)) return;
      if (!p.initializer && nullScope(call.arguments[i], bindings)) {
        next.set(nullKey(p.name.text), []);
        return;
      }
      if (!call.arguments[i]) return;
      const values = literalsOf(file, call.arguments[i], bindings);
      if (values.length) next.set(p.name.text, values);
    });
    return next;
  }

  /** The binding key that marks a parameter handed `null` (never an identifier's text). */
  const nullKey = (name) => `\0null:${name}`;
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
   * Whether a `try` lets a refusal raised in its block go: it has a `catch` that does not always
   * rethrow (`catch {}`, `catch (e) { log(e); }`, `catch { return false; }`, a rethrow under a
   * condition). A catch that throws on every path, or rethrows every APIError first
   * (`if (e instanceof APIError) throw e`: a refusal is one), hands the refusal on.
   */
  function trySwallows(st) {
    const clause = st.catchClause;
    if (!clause) return false;
    const param = clause.variableDeclaration?.name;
    const always = (x) =>
      Boolean(x) &&
      (ts.isThrowStatement(x) ||
        (ts.isBlock(x) && x.statements.some(always)) ||
        (ts.isIfStatement(x) && always(x.thenStatement) && always(x.elseStatement)));
    const rethrowsRefusal = (x) => {
      if (!ts.isIfStatement(x) || !param || !ts.isIdentifier(param)) return false;
      const cond = unwrap(x.expression);
      return (
        ts.isBinaryExpression(cond) &&
        cond.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
        unwrap(cond.left)?.getText() === param.text &&
        cond.right.getText() === "APIError" &&
        always(x.thenStatement)
      );
    };
    for (const x of clause.block.statements) {
      if (always(x) || rethrowsRefusal(x)) return false;
      if (exits(x)) return true;
    }
    return true;
  }

  /** Whether a statement only answers a fixed value: `return true`, `return null`, `return;`, `;`. */
  function answersOnly(st) {
    if (ts.isEmptyStatement(st)) return true;
    if (!ts.isReturnStatement(st)) return false;
    const e = st.expression && unwrap(st.expression);
    if (!e) return true;
    const K = ts.SyntaxKind;
    return (
      e.kind === K.TrueKeyword ||
      e.kind === K.FalseKeyword ||
      e.kind === K.NullKeyword ||
      ts.isNumericLiteral(e) ||
      ts.isStringLiteralLike(e) ||
      (ts.isIdentifier(e) && e.text === "undefined")
    );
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

  /** Whether a property or local name is a role's: `role`, `orgRole`. */
  const isRoleKey = (key) => key === "role" || key.endsWith("Role");

  /**
   * `g.role`, `role`, `member.orgRole`: an expression that names a role. A local renamed from a
   * role property reads the same as plain `{ role }`: `const { role: r } = …`,
   * `const [{ role: r }] = …`, `for (const { role: r } of …)`, `({ role: r }) => …`.
   */
  function namesRole(node) {
    const n = unwrap(node);
    if (!n) return false;
    if (ts.isPropertyAccessExpression(n)) return isRoleKey(n.name.text);
    if (!ts.isIdentifier(n)) return false;
    if (isRoleKey(n.text)) return true;
    const site = bindingSite(n.text, n);
    const key = site ? elementBinding(site.name, n.text)?.propertyName : undefined;
    return Boolean(key && (ts.isIdentifier(key) || ts.isStringLiteral(key)) && isRoleKey(key.text));
  }

  /** Whether binding name `b` (an identifier or a destructuring pattern) binds `name`. */
  function bindsName(b, name) {
    if (ts.isIdentifier(b)) return b.text === name;
    if (ts.isObjectBindingPattern(b) || ts.isArrayBindingPattern(b))
      return b.elements.some((el) => !ts.isOmittedExpression(el) && bindsName(el.name, name));
    return false;
  }

  /** The destructuring element of pattern `b` (at any depth) that binds `name`; null for none. */
  function elementBinding(b, name) {
    if (!ts.isObjectBindingPattern(b) && !ts.isArrayBindingPattern(b)) return null;
    for (const el of b.elements) {
      if (ts.isOmittedExpression(el)) continue;
      if (ts.isIdentifier(el.name) && el.name.text === name) return el;
      const inner = elementBinding(el.name, name);
      if (inner) return inner;
    }
    return null;
  }

  /**
   * Where a local name is declared, searched outward from `at`: `name` is the binding name that
   * declares it (an identifier or a destructuring pattern) and `from` the expression it is bound
   * from — a `const` / `let` initializer (plain or destructured: `const [g] = a.grants`,
   * `const { role } = a.grants[0]`) or the iterable of a `for…of` (`for (const g of a.grants)`);
   * `from` is null for a parameter. Null for an unknown name.
   */
  function bindingSite(name, at) {
    for (let p = at.parent; p; p = p.parent) {
      const param = ts.isFunctionLike(p)
        ? (p.parameters ?? []).find((q) => bindsName(q.name, name))
        : undefined;
      if (param) return { name: param.name, from: null };
      const loop =
        (ts.isForOfStatement(p) || ts.isForInStatement(p)) &&
        ts.isVariableDeclarationList(p.initializer)
          ? p.initializer.declarations.find((d) => bindsName(d.name, name))
          : undefined;
      if (loop) return { name: loop.name, from: p.expression };
      const statements =
        ts.isBlock(p) || ts.isSourceFile(p) || ts.isCaseClause(p) || ts.isDefaultClause(p)
          ? p.statements
          : null;
      if (!statements) continue;
      for (const st of statements) {
        if (!ts.isVariableStatement(st)) continue;
        for (const d of st.declarationList.declarations)
          if (d.initializer && bindsName(d.name, name))
            return { name: d.name, from: d.initializer };
      }
    }
    return null;
  }

  /** The expression a local name is bound from (see `bindingSite`); null for a parameter or an unknown name. */
  function boundFrom(name, at) {
    return bindingSite(name, at)?.from ?? null;
  }

  /** The identifier an access chain starts from: `g` of `g.role`, `x` of `x.list.at(0)`. */
  function baseIdentifier(node) {
    let n = unwrap(node);
    while (
      n &&
      (ts.isPropertyAccessExpression(n) ||
        ts.isElementAccessExpression(n) ||
        ts.isCallExpression(n))
    )
      n = unwrap(n.expression);
    return n && ts.isIdentifier(n) ? n : null;
  }

  /**
   * The property keys on the way down a destructuring pattern to the element that binds `name`:
   * `["grants", "role"]` for `r` in `{ grants: [{ role: r }] }`, `["grants"]` for `first` in
   * `{ grants: [first] }`; empty for a plain identifier or an unknown name.
   */
  function bindingPath(pattern, name) {
    const keys = [];
    for (let p = elementBinding(pattern, name); p && p !== pattern; p = p.parent) {
      if (!ts.isBindingElement(p)) continue;
      const key = p.propertyName ?? (ts.isObjectBindingPattern(p.parent) ? p.name : undefined);
      if (key && (ts.isIdentifier(key) || ts.isStringLiteralLike(key))) keys.push(key.text);
    }
    return keys;
  }

  /**
   * Whether an expression is the caller's grants or comes from them: its text names `grants`
   * (`a.grants`, `a.grants.find(…)`, `a.grants[0]`), or it starts from a local bound from such an
   * expression (`const g = a.grants.at(0)`, `const [g] = a.grants`, `for (const g of a.grants)`),
   * or a local destructured from under a `grants` key, at any depth and renamed or not
   * (`const { grants: [{ role: r }] } = a`, `const { grants: gs } = a; const [g] = gs`,
   * `for (const { grants: [first] } of [a])`, `({ grants: [{ role }] }) => …`).
   */
  function fromGrants(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 3) return false;
    if (/\bgrants\b/.test(n.getText())) return true;
    const base = baseIdentifier(n);
    const site = base && bindingSite(base.text, base);
    if (!site) return false;
    if (bindingPath(site.name, base.text).includes("grants")) return true;
    return Boolean(site.from && fromGrants(site.from, depth + 1));
  }

  /** A function a call or a reference reaches: a local, a named import or `ns.fn` of `import * as ns`. */
  function resolveFunction(file, expr) {
    const entry = load(file);
    if (!entry || !expr) return null;
    if (ts.isIdentifier(expr)) {
      const local = entry.functions.get(expr.text);
      if (local) return { file, fn: local };
      const imported = entry.imports.get(expr.text);
      const fn = imported && load(imported.file)?.functions.get(imported.name);
      return fn ? { file: imported.file, fn } : null;
    }
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
      const ns = entry.namespaces.get(expr.expression.text);
      const fn = ns && load(ns)?.functions.get(expr.name.text);
      return fn ? { file: ns, fn } : null;
    }
    return null;
  }

  /**
   * Whether an expression is the role names of the caller's grants: `a.grants.map((g) => g.role)`,
   * `new Set(…)` of it, a local bound from it, or a helper whose body maps them (`roleKeys(a)`).
   */
  function rolesFromGrants(file, node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 3) return false;
    const text = n.getText();
    if (/\bgrants\b/.test(text) && /role/i.test(text)) return true;
    if (ts.isCallExpression(n)) {
      const target = resolveFunction(file, n.expression);
      const body = target?.fn.getText(load(target.file).sf) ?? "";
      if (/\bgrants\b/.test(body) && /\.role\b/.test(body)) return true;
    }
    const base = baseIdentifier(n);
    const init = base && boundFrom(base.text, base);
    return Boolean(init && rolesFromGrants(file, init, depth + 1));
  }

  /**
   * Whether `n` reads the CALLER's grants: the role side comes from them (`fromGrants`: the text
   * names `grants`, or a grant bound by find / at / an index / destructuring / for…of), or `n` sits
   * in a callback handed to a method of something that comes from them
   * (`a.grants.some((g) => g.role === "owner")`, `a.grants.filter(…).some(({ role }) => …)`). A role
   * compared on any other record (a member being changed, a report's audience, a directory group)
   * is data, not a gate.
   */
  function readsCallerGrants(n, roleSide) {
    if (fromGrants(roleSide)) return true;
    for (let p = n.parent; p; p = p.parent) {
      if (!ts.isArrowFunction(p) && !ts.isFunctionExpression(p)) continue;
      const call = p.parent;
      return Boolean(
        call &&
        ts.isCallExpression(call) &&
        call.arguments.includes(p) &&
        ts.isPropertyAccessExpression(call.expression) &&
        fromGrants(call.expression.expression),
      );
    }
    return false;
  }

  /**
   * A raw role comparison on the caller's grants: `a.grants.some((g) => g.role === "owner")` (or
   * `!==`, either side, or on a grant found / destructured from them),
   * `a.grants.some((g) => ["owner", "admin"].includes(g.role))`, or the mapped role names asked
   * for one (`a.grants.map((g) => g.role).includes("owner")`, `new Set(roles).has("admin")`), with a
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
      n.arguments.length === 1
    ) {
      const receiver = unwrap(n.expression.expression);
      if (!receiver) return false;
      if (namesRole(n.arguments[0]))
        return Boolean(
          ts.isArrayLiteralExpression(receiver) &&
          receiver.elements.some((el) =>
            literalsOf(file, el, bindings).some((v) => ROLE_NAMES.has(v)),
          ) &&
          readsCallerGrants(n, n.arguments[0]),
        );
      return (
        literalsOf(file, n.arguments[0], bindings).some((v) => ROLE_NAMES.has(v)) &&
        rolesFromGrants(file, receiver)
      );
    }
    return false;
  }

  /**
   * Whether an expression is a caller's resolved permission set (`resolvePermissions(…)`, or a
   * local bound from it): its `.mayHave("x")` / `.has("x")` asks a permission like can().
   */
  function permissionSet(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 3) return false;
    if (/\bresolvePermissions\(/.test(n.getText())) return true;
    const base = baseIdentifier(n);
    const init = base && boundFrom(base.text, base);
    return Boolean(init && permissionSet(init, depth + 1));
  }

  /**
   * Whether a scope argument asks "anywhere": absent, `null`, `undefined`, or a parameter the call
   * site handed one of those (`bind`).
   */
  function nullScope(arg, bindings) {
    const n = unwrap(arg);
    return (
      !n ||
      n.kind === ts.SyntaxKind.NullKeyword ||
      (ts.isIdentifier(n) && (n.text === "undefined" || Boolean(bindings?.has(nullKey(n.text)))))
    );
  }

  /**
   * Whether a resolved permission set (see `permissionSet`) was resolved on no node:
   * `resolvePermissions(grants, null)`, directly or through a local bound from it. Its `.has` /
   * `.mayHave` answers for a grant anywhere in the academy.
   */
  function anyNodeSet(node, bindings, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 3) return false;
    if (ts.isCallExpression(n) && calleeName(n) === "resolvePermissions")
      return nullScope(n.arguments[1], bindings);
    const base = baseIdentifier(n);
    const init = base && boundFrom(base.text, base);
    if (init) return anyNodeSet(init, bindings, depth + 1);
    let found = false;
    const visit = (x) => {
      if (found || ts.isFunctionLike(x)) return;
      if (ts.isCallExpression(x) && calleeName(x) === "resolvePermissions")
        found = nullScope(x.arguments[1], bindings);
      else ts.forEachChild(x, visit);
    };
    visit(n);
    return found;
  }

  /** The name a call is made by: `f` of `f(…)` and of `ns.f(…)`. */
  function calleeName(call) {
    const c = call.expression;
    return ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : "";
  }

  const roleOnlyCache = new Map();
  /**
   * Whether a helper admits by a role name alone: it is one of ROLE_GATE_HELPERS, or its body
   * compares the caller's roles (or calls such a helper), and it asks no permission itself.
   */
  function isRoleOnlyHelper(file, name, target, depth = 0) {
    if (target && asksPermission(target.fn)) return false;
    if (ROLE_GATE_HELPERS.has(name)) return true;
    if (!target || depth > 3) return false;
    const id = `${target.file}:${target.fn.pos}`;
    if (roleOnlyCache.has(id)) return roleOnlyCache.get(id);
    roleOnlyCache.set(id, false);
    const found = containsRoleGate(target.file, target.fn, new Map(), depth + 1);
    roleOnlyCache.set(id, found);
    return found;
  }

  /** Whether a subtree reaches a role-name gate (a raw comparison, a role helper called or passed). */
  function containsRoleGate(file, node, bindings, depth = 0) {
    let found = false;
    const find = (x) => {
      if (found) return;
      if (isRawRoleComparison(file, x, bindings)) found = true;
      else if (ts.isCallExpression(x)) {
        const name = calleeName(x);
        if (!PERMISSION_CALLS.has(name) && name) {
          const target = resolveFunction(file, x.expression);
          if (isRoleOnlyHelper(file, name, target, depth)) found = true;
        }
        for (const arg of x.arguments)
          if (
            ts.isIdentifier(arg) &&
            isRoleOnlyHelper(file, arg.text, resolveFunction(file, arg), depth)
          )
            found = true;
      }
      if (!found) ts.forEachChild(x, find);
    };
    find(node);
    return found;
  }

  /**
   * Whether one operand of a condition admits by a role name alone: it reaches a role-name gate
   * and asks no permission (`seesAll(a)`, `a.grants.some((g) => g.role === "owner")`,
   * `[a].every(seesAcademyGrants)`, or a local bound from one: `const owner = isAcademyOwner(a)`).
   */
  function isRoleOperand(file, operand, bindings, depth = 0) {
    const n = unwrap(operand);
    if (!n || depth > 3) return false;
    if (ts.isIdentifier(n)) {
      const init = boundFrom(n.text, n);
      return Boolean(init && isRoleOperand(file, init, bindings, depth + 1));
    }
    let perm = false;
    const find = (x) => {
      if (perm) return;
      if (ts.isCallExpression(x) && PERMISSION_CALLS.has(calleeName(x))) perm = true;
      else ts.forEachChild(x, find);
    };
    find(n);
    return !perm && containsRoleGate(file, n, bindings);
  }

  const K_AND = () => ts.SyntaxKind.AmpersandAmpersandToken;
  const K_OR = () => ts.SyntaxKind.BarBarToken;
  const isLogical = (n) =>
    ts.isBinaryExpression(n) &&
    (n.operatorToken.kind === K_AND() || n.operatorToken.kind === K_OR());
  const isNot = (n) =>
    ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken;
  const isWrapper = (n) =>
    ts.isParenthesizedExpression(n) ||
    ts.isAsExpression(n) ||
    ts.isNonNullExpression(n) ||
    ts.isAwaitExpression(n) ||
    (ts.isSatisfiesExpression?.(n) ?? false);

  /** Whether a role-name operand sits in `n` (through parentheses, `!`, `&&`, `||`) at a parity `ok` accepts. */
  function roleIn(file, n, bindings, parity, ok) {
    if (!n) return false;
    if (isWrapper(n)) return roleIn(file, n.expression, bindings, parity, ok);
    if (isNot(n)) return roleIn(file, n.operand, bindings, parity ^ 1, ok);
    if (isLogical(n))
      return (
        roleIn(file, n.left, bindings, parity, ok) || roleIn(file, n.right, bindings, parity, ok)
      );
    return ok(parity) && isRoleOperand(file, n, bindings);
  }

  /**
   * Whether a permission call is only an alternative to a role name in one condition, so the role
   * alone passes: `if (!seesAll(a) && !can(a, "x", p)) throw`, `seesAll(a) || can(a, "x", p)`,
   * `!(isAcademyOwner(a) || allowedOn(…))`. A conjunction (`if (!seesAll(a) || !can(…)) throw`, both
   * needed) keeps the permission a gate.
   */
  function roleAlternative(file, call, bindings) {
    let parity = 0;
    let child = call;
    for (let p = call.parent; p; child = p, p = p.parent) {
      if (isWrapper(p)) continue;
      if (isNot(p)) {
        parity ^= 1;
        continue;
      }
      // a callback's value is the call's (`nodes.every((n) => can(a, "x", n))`)
      if (ts.isArrowFunction(p) && p.body === child) continue;
      if (ts.isCallExpression(p) && p.arguments.includes(child) && ts.isArrowFunction(child))
        continue;
      if (!isLogical(p)) break;
      const other = p.left === child ? p.right : p.left;
      const or = p.operatorToken.kind === K_OR();
      const here = parity;
      if (roleIn(file, other, bindings, 0, (rp) => rp === here && (or ? here === 0 : here === 1)))
        return true;
    }
    return false;
  }

  /**
   * Whether a role holder never reaches the branch a gate sits in, inside `fn`:
   * `if (!seesAll(a)) requirePermission(…)`, `if (isAcademyOwner(a)) {…} else requireOn(…)`.
   */
  function roleBypassed(file, call, bindings, fn) {
    const skips = (cond, inThen) => {
      const n = isWrapper(cond) ? cond.expression : cond;
      if (!n) return false;
      if (isWrapper(n)) return skips(n, inThen);
      if (isNot(n)) return skips(n.operand, !inThen);
      if (inThen && ts.isBinaryExpression(n) && n.operatorToken.kind === K_AND())
        return skips(n.left, true) || skips(n.right, true);
      if (!inThen && ts.isBinaryExpression(n) && n.operatorToken.kind === K_OR())
        return skips(n.left, false) || skips(n.right, false);
      return !inThen && isRoleOperand(file, n, bindings);
    };
    let child = call;
    for (let p = call.parent; p && child !== fn; child = p, p = p.parent) {
      if (!ts.isIfStatement(p)) continue;
      if (p.thenStatement === child && skips(p.expression, true)) return true;
      if (p.elseStatement === child && skips(p.expression, false)) return true;
    }
    return false;
  }

  /** Whether a statement leaves the flow: throw, return, continue, break (in a block or nested if). */
  function exits(st) {
    if (!st) return false;
    if (
      ts.isThrowStatement(st) ||
      ts.isReturnStatement(st) ||
      ts.isContinueStatement(st) ||
      ts.isBreakStatement(st)
    )
      return true;
    if (ts.isBlock(st)) return st.statements.some(exits);
    if (ts.isIfStatement(st)) return exits(st.thenStatement) || exits(st.elseStatement);
    return false;
  }

  /** Whether every path through a statement leaves the flow (throw, return, continue, break). */
  function leaves(st) {
    if (!st) return false;
    if (
      ts.isThrowStatement(st) ||
      ts.isReturnStatement(st) ||
      ts.isContinueStatement(st) ||
      ts.isBreakStatement(st)
    )
      return true;
    if (ts.isBlock(st)) return st.statements.some(leaves);
    if (ts.isIfStatement(st)) return leaves(st.thenStatement) && leaves(st.elseStatement);
    return false;
  }

  /** Whether a path through a statement leaves by `return` (in a block or nested if). */
  function returnsFrom(st) {
    if (!st) return false;
    if (ts.isReturnStatement(st)) return true;
    if (ts.isBlock(st)) return st.statements.some(returnsFrom);
    if (ts.isIfStatement(st)) return returnsFrom(st.thenStatement) || returnsFrom(st.elseStatement);
    return false;
  }

  /** Whether a path through a statement leaves by `throw` (in a block or nested if). */
  function throwsFrom(st) {
    if (!st) return false;
    if (ts.isThrowStatement(st)) return true;
    if (ts.isBlock(st)) return st.statements.some(throwsFrom);
    if (ts.isIfStatement(st)) return throwsFrom(st.thenStatement) || throwsFrom(st.elseStatement);
    return false;
  }

  /** Whether work (a statement that is not only a fixed answer) follows `st` before `fn` ends. */
  function workAfter(st, fn) {
    for (let p = st; p && p !== fn; p = p.parent) {
      const parent = p.parent;
      const list =
        parent && (ts.isBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent))
          ? parent.statements
          : null;
      if (list && list.slice(list.indexOf(p) + 1).some((r) => !answersOnly(r))) return true;
    }
    return false;
  }

  /** The names an expression reads (not property names, keys or the names it declares). */
  function readsNames(node, names) {
    const visit = (x) => {
      if (ts.isIdentifier(x)) {
        const p = x.parent;
        const declared =
          (p && ts.isPropertyAccessExpression(p) && p.name === x) ||
          (p && ts.isPropertyAssignment(p) && p.name === x) ||
          (p && ts.isBindingElement(p) && (p.name === x || p.propertyName === x)) ||
          (p && ts.isParameter(p) && p.name === x) ||
          (p && ts.isVariableDeclaration(p) && p.name === x) ||
          (p && (ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p)) && p.name === x);
        if (!declared) names.add(x.text);
        return;
      }
      ts.forEachChild(x, visit);
    };
    visit(node);
  }

  const GROWS = new Set(["push", "unshift", "add", "set"]);
  const ASSIGNS = () =>
    new Set([
      ts.SyntaxKind.EqualsToken,
      ts.SyntaxKind.BarBarEqualsToken,
      ts.SyntaxKind.AmpersandAmpersandEqualsToken,
      ts.SyntaxKind.QuestionQuestionEqualsToken,
    ]);
  const rootsCache = new WeakMap();

  /**
   * The expressions of `fn` whose value decides a throw or a return: the condition of an `if`
   * whose branch throws / returns / continues / breaks, `fn`'s own returned values when its caller
   * guards on them (`returned`), and, followed back through the names they read, the initializers
   * of those names, what was pushed into them and what was assigned to them. A permission asked
   * anywhere inside one of these guards the flow; asked anywhere else it only fills a flag.
   *
   * Inside a helper (`inner`, depth > 0) whose caller ignores its answer (not `returned`), an `if`
   * that leaves only by `return` / `continue` / `break` ends only the helper: it guards the work
   * that follows it in the helper, and nothing when nothing does (ACA-2649, CTO 28 Nov, FIG-88),
   * so `function outer(a) { if (!can(…)) return; }` called as `outer(a); await work(a)` gates
   * nothing, while `if (!can(…)) return; await work(a)` inside it and `if (!can(…)) throw …` stay
   * gates. The same rule as a catch that leaves by `return` (see the try in `collect`).
   */
  function guardRoots(fn, returned, inner = false) {
    let cached = rootsCache.get(fn);
    if (!cached) rootsCache.set(fn, (cached = {}));
    const k = `${returned ? "returned" : "own"}:${inner && !returned ? "inner" : "flow"}`;
    if (cached[k]) return cached[k];
    const endsOnlyHelper = inner && !returned;
    const roots = new Set();
    const decls = [];
    const loops = [];
    const grows = [];
    const assigns = [];
    const assignKinds = ASSIGNS();
    const scan = (n) => {
      if (ts.isIfStatement(n) && (exits(n.thenStatement) || exits(n.elseStatement))) {
        if (
          !endsOnlyHelper ||
          throwsFrom(n.thenStatement) ||
          throwsFrom(n.elseStatement) ||
          workAfter(n, fn)
        )
          roots.add(n.expression);
      } else if (ts.isVariableDeclaration(n) && n.initializer) decls.push(n);
      else if (
        (ts.isForOfStatement(n) || ts.isForInStatement(n)) &&
        ts.isVariableDeclarationList(n.initializer)
      )
        loops.push(n);
      else if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        GROWS.has(n.expression.name.text) &&
        baseIdentifier(n.expression.expression)
      )
        grows.push(n);
      else if (ts.isBinaryExpression(n) && assignKinds.has(n.operatorToken.kind)) assigns.push(n);
      ts.forEachChild(n, scan);
    };
    if (returned && fn.body) {
      if (!ts.isBlock(fn.body)) roots.add(fn.body);
      const own = (n) => {
        if (ts.isReturnStatement(n) && n.expression) roots.add(n.expression);
        if (!ts.isFunctionLike(n)) ts.forEachChild(n, own);
      };
      if (ts.isBlock(fn.body)) ts.forEachChild(fn.body, own);
    }
    scan(fn);
    const names = new Set();
    const scanned = new Set();
    let changed = true;
    while (changed) {
      changed = false;
      for (const r of roots)
        if (!scanned.has(r)) {
          scanned.add(r);
          readsNames(r, names);
        }
      const add = (e) => {
        if (e && !roots.has(e)) {
          roots.add(e);
          changed = true;
        }
      };
      const bound = (b) => [...names].some((name) => bindsName(b, name));
      for (const d of decls) if (bound(d.name)) add(d.initializer);
      for (const l of loops)
        if (l.initializer.declarations.some((d) => bound(d.name))) add(l.expression);
      for (const g of grows)
        if (names.has(baseIdentifier(g.expression.expression).text))
          for (const arg of g.arguments) add(arg);
      for (const a of assigns) {
        const base = baseIdentifier(a.left);
        if (base && names.has(base.text)) add(a.right);
      }
    }
    cached[k] = roots;
    return roots;
  }

  /** Whether `n` (inside `fn`) is part of an expression that decides a throw or a return. */
  function guards(n, fn, returned, inner = false) {
    const roots = guardRoots(fn, returned, inner);
    for (let p = n; p; p = p.parent) {
      if (roots.has(p)) return true;
      if (p === fn) break;
    }
    return false;
  }

  /**
   * Walk `node` for the facts. `swallowed` is set below a `.catch(…)` that lets a refusal go
   * (`swallowsRefusal`), and is "tail" in a `try` whose catch lets it go where nothing after the
   * gate is guarded by it (`trySwallows`): there a permission is never a gate (it is listed among
   * the checks) and a require/assert helper is no guard. `returned` says the caller guards on what
   * `node` returns.
   *
   * A permission is a gate (`required` / `requiredViaHelper`) when it is asked by
   * requirePermission / requireOn, or by can / allowedOn / holdsAsStaff inside an expression that
   * decides a throw or a return (`guards`). It is only a check when it fills a flag, when a
   * refusal is swallowed, when a role name alone is its alternative in one condition
   * (`roleAlternative`), or when a role holder never reaches it (`roleBypassed`).
   */
  function collect(
    file,
    node,
    out,
    depth,
    seen,
    bindings = new Map(),
    swallowed = false,
    returned = false,
  ) {
    const entry = load(file);
    if (!entry || !node) return;
    // false; true below a refusal let go; "tail" in a region whose refusal a try's catch lets go,
    // where a gate still guards any work after it (see the try below).
    let mode = swallowed;
    const as = (m, n) => {
      const prev = mode;
      mode = m;
      walk(n);
      mode = prev;
    };
    const gateOrCheck = (key, call) => {
      if (mode) out.swallowed.add(key);
      else if (roleAlternative(file, call, bindings) || roleBypassed(file, call, bindings, node))
        out.checks.add(key);
      else (depth === 0 ? out.required : out.requiredViaHelper).add(key);
    };
    const follow = (name, target, call, args) => {
      if (!target || depth >= MAX_DEPTH) return;
      const next = args ? bind(file, target.fn, call, bindings) : new Map();
      const guarded = !mode && guards(call, node, returned, depth > 0);
      const id = `${target.file}:${target.fn.pos}:${bindingKey(next)}:${mode}:${guarded}`;
      if (seen.has(id)) return;
      seen.add(id);
      collect(target.file, target.fn, out, depth + 1, seen, next, mode, guarded);
    };
    const walk = (n) => {
      if (ts.isTryStatement(n) && trySwallows(n)) {
        // A refusal raised in the block ends in a catch that lets it go (try/catch swallow, CTO
        // 28 Nov, FIG-88). A gate still guards the work after it in the block
        // (`try { requireOn(…); await archive(…) } catch { failed.push(id) }`), what follows the
        // try when the catch leaves the flow, and the answer when the caller guards on it
        // (`returned`). Otherwise its statement is the "tail": a gate there guards only work that
        // follows it further in, in the same block of a helper it calls
        // (`try { result = await callTool(…) } catch (e) { result = toolError(e) }`); one followed
        // by nothing but a returned literal (`try { requirePermission(…); return true } catch {
        // return false }` read as a flag) or by nothing at all before a catch that falls through
        // (`catch {}`, `catch (e) { log(e) }`) gates nothing. The catch and finally as they are.
        // Inside a helper (depth > 0) a catch that leaves by `return` ends only the helper: it
        // leaves the flow only when the caller guards on the helper's answer (`returned`), so
        // `function check(a) { try { requirePermission(…) } catch { return } }` called as
        // `check(a); await work()` gates nothing, and `if (!check(a)) throw …` keeps it a gate.
        const base = mode === true;
        const statements = n.tryBlock.statements;
        const catchExits =
          leaves(n.catchClause.block) &&
          (depth === 0 || returned || !returnsFrom(n.catchClause.block));
        statements.forEach((st, i) => {
          const rest = statements.slice(i + 1);
          const work = rest.some((r) => !answersOnly(r));
          const answers = rest.some(ts.isReturnStatement);
          as(work || (answers ? returned : catchExits) ? base : base || "tail", st);
        });
        walk(n.catchClause);
        if (n.finallyBlock) walk(n.finallyBlock);
        return;
      }
      if (mode === "tail" && (ts.isBlock(n) || ts.isCaseClause(n) || ts.isDefaultClause(n))) {
        // In the tail: a statement followed by work in the same block guards it; the last stay the tail.
        n.statements.forEach((st, i) =>
          as(n.statements.slice(i + 1).some((r) => !answersOnly(r)) ? false : "tail", st),
        );
        return;
      }
      if (ts.isCallExpression(n) && swallowsRefusal(file, n)) {
        // `x(…).catch(() => null)`: the receiver is walked as swallowed, the handler as it is.
        collect(file, n.expression.expression, out, depth, seen, bindings, true, false);
        for (const arg of n.arguments) walk(arg);
        return;
      }
      if (isRawRoleComparison(file, n, bindings)) out.roleGates.add(RAW_ROLE_COMPARISON);
      if (ts.isCallExpression(n)) {
        // A helper handed over as a callback (`[a].every(seesAcademyGrants)`, `ids.map(revokeOne)`)
        // runs as part of the call: a role helper among them is a gate, and it is walked.
        for (const arg of n.arguments) {
          if (!ts.isIdentifier(arg)) continue;
          const target = resolveFunction(file, arg);
          if (!target && !ROLE_GATE_HELPERS.has(arg.text)) continue;
          if (ROLE_GATE_HELPERS.has(arg.text) && !(target && asksPermission(target.fn)))
            out.roleGates.add(arg.text);
          follow(arg.text, target, n, false);
        }
      }
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        (n.expression.name.text === "mayHave" || n.expression.name.text === "has") &&
        permissionSet(n.expression.expression)
      ) {
        // `resolvePermissions(toIamGrants(a), path).has("x")` / `.mayHave("x")`: read like can().
        // Resolved with a null path it asks "anywhere": never a gate (see `anyNodeSet`).
        const gate =
          !mode &&
          !anyNodeSet(n.expression.expression, bindings) &&
          guards(n, node, returned, depth > 0);
        for (const key of literalsOf(file, n.arguments[0], bindings)) {
          if (gate) gateOrCheck(key, n);
          else if (mode) out.swallowed.add(key);
          else out.checks.add(key);
        }
      }
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
        // `policy.holdsRole(a, "owner")`: a role helper reached through a namespace or an object.
        const name = n.expression.name.text;
        const target = resolveFunction(file, n.expression);
        if (ROLE_GATE_HELPERS.has(name) && !(target && asksPermission(target.fn)))
          out.roleGates.add(name);
        if (target) {
          if (/^(require|assert)[A-Z]/.test(name) && !mode) out.guards.add(name);
          follow(name, target, n, true);
        }
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const name = n.expression.text;
        if (name === "requirePermission" || name === "requireOn") {
          const keys = literalsOf(file, n.arguments[1], bindings);
          for (const key of keys) gateOrCheck(key, n);
          if (!keys.length && !mode) out.dynamicPermission = true;
        } else if (name === "can" || name === "holdsAsStaff" || name === "allowedOn") {
          // A can() whose answer decides a throw or a return is a gate (`if (!can(a, "x")) throw`,
          // `if (!nodes.every((n) => can(a, "x", n))) throw`, a helper whose answer the caller
          // throws on); one that only fills a flag is a check. The same for `holdsAsStaff(a, "x")`
          // (lib/authz.ts: `can` anywhere in the academy, or the key on the caller's own teams) and
          // `allowedOn(a, "x", object)` (lib/relations.ts, the key on one object; `requireOn` is its
          // gate, like `requirePermission`). Asked on no node — `can(a, "x", null)`, or
          // `holdsAsStaff`, which is always "anywhere in the academy" — it is never a gate: a grant
          // on one branch would decide a write about another branch's record (record-node rule,
          // narrow form, ACA-2649, CTO 28 Nov, FIG-88). `requirePermission` / `requireOn` with a
          // null node still gate in this form.
          const anyNode =
            name === "holdsAsStaff" || (name === "can" && nullScope(n.arguments[2], bindings));
          const gate = !mode && !anyNode && guards(n, node, returned, depth > 0);
          for (const key of literalsOf(file, n.arguments[1], bindings)) {
            if (gate) gateOrCheck(key, n);
            else if (mode) out.swallowed.add(key);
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
          const target = resolveFunction(file, n.expression);
          if (ROLE_GATE_HELPERS.has(name) && !(target && asksPermission(target.fn)))
            out.roleGates.add(name);
          if (/^(require|assert)[A-Z]/.test(name) && !mode) out.guards.add(name);
          follow(name, target, n, true);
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
      swallowed: new Set(),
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
    // "flag": permissions were read, but none gates the flow (only flags, or swallowed refusals).
    const permissionSource = out.required.size
      ? "literal"
      : out.requiredViaHelper.size
        ? "helper"
        : out.dynamicPermission
          ? "dynamic"
          : org
            ? "org"
            : out.checks.size || out.swallowed.size
              ? "flag"
              : "none";
    return {
      handlerResolved: Boolean(handler),
      ...(handlerName ? { handlerName } : {}),
      requestType,
      permission,
      permissionSource,
      org,
      permissionChecks: sorted(new Set([...out.checks, ...out.swallowed])).filter(
        (k) => !permission.includes(k),
      ),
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
