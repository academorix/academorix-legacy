// The organization guard a handler opens with, proven from source with the TypeScript parser
// (BL 2.12, ADR 0030; CTO ruling 27 Nov 2026). Used by lib/handler-facts.mjs, so the action
// catalogue and write-permissions see an organization write as declaring a permission.
//
// An organization write is admitted by the caller's organization role (account_members, read by
// their own user id), never by an academy grant, so no academy key can name it. A handler that
// opens with one of ORG_GUARDS declares the ORGANIZATION permission `org:<action>`, where
// <action> is a key of the organization action table (`ACTIONS` in ORG_ACTIONS_FILE, the table
// `orgCan` reads). The proof is the one the Ops roster guards get:
//   1. the guard is awaited in the handler body's FIRST top-level statement (after any `let a;`,
//      which runs nothing), through the `guard(async () => …)` wrapper of services/platform/service-kit/errors.ts:
//      `const … = await G(…)`, `await G(…)`, `a = await G(…)`, `return …`, or inside a call that
//      encloses it there. Under try / catch / finally, if, `?:`, `&&`, `||`, `??`, a loop, switch,
//      a label or a nested block it is never taken: there it can be skipped or its refusal caught;
//   2. G is reached by name AND defining file (a function of the same name elsewhere does not
//      count), called directly (not `G?.(…)`);
//   3. no other call, `new`, `await` or tagged template starts before it, except the calls that
//      enclose it;
//   4. nothing runs inside its own arguments, and the action is a string literal that names a key
//      of the action table (an unknown or computed action is not taken).
// Anything else leaves the write undeclared. Nothing here is a list of exempt endpoints.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isFollowedSpecifier, resolveImport } from "./resolve-import.function.mjs";

/**
 * The organization guards, each named with the files that define it.
 *
 *   requireOrgPermission(id, action)  services/platform/tenancy/src/modules/org/services/org-guard.service.ts: the caller's
 *                                     organization membership (not_found otherwise) and
 *                                     `orgMayTake` for `action` (argument 1, a string literal);
 *                                     services/id/identity/src/modules/org/functions/org-guard.function.ts: the same guard,
 *                                     asked of tenancy as the caller (identity keeps no
 *                                     organization table), for an organization's single sign-on
 */
export const ORG_GUARDS = Object.freeze({
  requireOrgPermission: Object.freeze({
    files: Object.freeze([
      "services/platform/tenancy/src/modules/org/services/org-guard.service.ts",
      "services/id/identity/src/modules/org/functions/org-guard.function.ts",
      "services/academorix/assistant/src/modules/ai_consent/functions/policy/org-guard.ts",
    ]),
    actionArgument: 1,
  }),
});

/** Where the organization actions are catalogued: the keys of `ACTIONS` (orgCan's table). */
export const ORG_ACTIONS_FILE = "packages/academorix/domain/src/core/platform/organizations.ts";
export const ORG_ACTIONS_TABLE = "ACTIONS";

/** The prefix of an ORGANIZATION permission (`org:<action>`), never an academy key. */
export const ORG_PERMISSION_PREFIX = "org:";

/** The error wrapper whose callback is the handler's real body (as in handler-facts.mjs). */
const BODY_WRAPPERS = Object.freeze({
  guard: Object.freeze({ file: "services/platform/service-kit/errors.ts" }),
});

const inFile = (path, want) => path === want || path.endsWith(`/${want}`);

/**
 * A reader of organization guards over a set of source files. `read(path)` returns the text or
 * undefined; the default reads the disk. Parsed files are cached for the life of the reader.
 */
export function createOrgGuardReader(ts, { read } = {}) {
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
  const actionTables = new Map();

  function resolveRelative(fromFile, spec) {
    return resolveImport(fromFile, spec, exists);
  }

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
    const objects = new Map(); // top-level `const X = { … }` -> the object literal
    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name) functions.set(st.name.text, st);
      else if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (!ts.isIdentifier(d.name) || !d.initializer) continue;
          const init = unwrap(d.initializer);
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
            functions.set(d.name.text, init);
          else if (ts.isObjectLiteralExpression(init)) objects.set(d.name.text, init);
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
        if (target && named && ts.isNamedImports(named))
          for (const el of named.elements) {
            if (el.isTypeOnly) continue;
            imports.set(el.name.text, { file: target, name: (el.propertyName ?? el.name).text });
          }
      }
    }
    const entry = { sf, functions, imports, objects };
    cache.set(file, entry);
    return entry;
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

  const unwrapAwait = (node) => {
    const n = unwrap(node);
    return n && ts.isAwaitExpression(n) ? unwrap(n.expression) : n;
  };

  /** A call that runs only when something is not nullish: `f?.(…)`, `a?.b(…)`. */
  const optional = (node) => ts.isOptionalChain(node);

  /** Where a called name is defined: a function of `file` or a relative import; else null. */
  function definitionOf(file, name) {
    const entry = load(file);
    if (entry?.functions.has(name)) return { file, name, fn: entry.functions.get(name) };
    const imported = entry?.imports.get(name);
    const fn = imported && load(imported.file)?.functions.get(imported.name);
    return fn ? { file: imported.file, name: imported.name, fn } : null;
  }

  /**
   * The entry of `table` the call `node` reaches (by name AND defining file, one of the entry's
   * `files`, or its `file`), or null. `specFile` is the entry file it matched.
   */
  function namedCall(file, node, table) {
    if (!node || !ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return null;
    const def = definitionOf(file, node.expression.text);
    if (!def || !Object.hasOwn(table, def.name)) return null;
    const spec = table[def.name];
    const specFile = (spec.files ?? [spec.file]).find((f) => inFile(def.file, f));
    return specFile ? { ...def, spec, specFile } : null;
  }

  /** The handler's real body: through `guard(async () => { … })` (or a block returning it). */
  function effectiveBody(file, fn) {
    let body = fn.body;
    for (let i = 0; i < 3 && body; i++) {
      let expr = body;
      if (ts.isBlock(body)) {
        const [only, ...rest] = body.statements;
        if (rest.length || !only || !ts.isReturnStatement(only) || !only.expression) break;
        expr = only.expression;
      }
      const call = unwrapAwait(expr);
      const callback = call && ts.isCallExpression(call) ? unwrap(call.arguments[0]) : null;
      if (
        !namedCall(file, call, BODY_WRAPPERS) ||
        call.arguments.length !== 1 ||
        !callback ||
        !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
      )
        break;
      body = callback.body;
    }
    return body;
  }

  /** Calls, `new`, tagged templates and awaits that run inline in `body` (not in nested functions). */
  function inlineSteps(body) {
    const steps = [];
    const visit = (n) => {
      if (n !== body && ts.isFunctionLike(n)) return;
      if (
        ts.isCallExpression(n) ||
        ts.isNewExpression(n) ||
        ts.isAwaitExpression(n) ||
        ts.isTaggedTemplateExpression(n)
      )
        steps.push(n);
      ts.forEachChild(n, visit);
    };
    visit(body);
    return steps;
  }

  const contains = (outer, inner) =>
    outer.getStart() <= inner.getStart() && inner.getEnd() <= outer.getEnd();

  /**
   * The guard call reached from `node` along an unconditional spine, or null: an `await` of the
   * guard, an `await` or a (non-optional) call whose argument leads to it, `x = …` when `assign`,
   * and `as` / `!` / `( )`. Anything else (`?:`, `&&`, `||`, `??`, a comma, a nested function) is
   * a path that can skip the guard.
   */
  function guardOnSpine(file, node, assign) {
    const n = unwrap(node);
    if (!n) return null;
    if (ts.isAwaitExpression(n)) {
      const call = unwrap(n.expression);
      const hit = namedCall(file, call, ORG_GUARDS);
      if (hit) return optional(call) ? null : { hit, awaited: n, call };
      return guardOnSpine(file, call, false);
    }
    if (
      assign &&
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(n.left)
    )
      return guardOnSpine(file, n.right, false);
    if (ts.isCallExpression(n) && !optional(n))
      for (const arg of n.arguments) {
        const found = guardOnSpine(file, arg, false);
        if (found) return found;
      }
    return null;
  }

  /** `let a;` (no initialiser): it runs nothing, so the guard may follow it. */
  const declaresOnly = (st) =>
    ts.isVariableStatement(st) &&
    st.declarationList.declarations.every((d) => !d.initializer && ts.isIdentifier(d.name));

  /**
   * A destructuring pattern that runs nothing itself: no default values (`{ a = f() }` would run
   * a call before the guard's result is read) and no computed names.
   */
  function plainBinding(name) {
    if (ts.isIdentifier(name)) return true;
    if (ts.isObjectBindingPattern(name))
      return name.elements.every(
        (el) =>
          !el.initializer &&
          !el.dotDotDotToken &&
          (!el.propertyName || ts.isIdentifier(el.propertyName)) &&
          plainBinding(el.name),
      );
    if (ts.isArrayBindingPattern(name))
      return name.elements.every(
        (el) => ts.isOmittedExpression(el) || (!el.initializer && plainBinding(el.name)),
      );
    return false;
  }

  /** The guard in the statement that opens a block body, or null (see the file's rule 1). */
  function openingGuard(file, body) {
    const st = body.statements.find((s) => !declaresOnly(s));
    if (!st) return null;
    if (ts.isVariableStatement(st) && st.declarationList.declarations.length === 1) {
      const [decl] = st.declarationList.declarations;
      return decl.initializer && plainBinding(decl.name)
        ? guardOnSpine(file, decl.initializer, false)
        : null;
    }
    if (ts.isExpressionStatement(st)) return guardOnSpine(file, st.expression, true);
    if (ts.isReturnStatement(st) && st.expression) return guardOnSpine(file, st.expression, false);
    return null;
  }

  /** The keys of the organization action table, read from the checkout the guard lives in. */
  function actionsFor(guardFile, specFile) {
    const root = guardFile.slice(0, guardFile.length - specFile.length);
    const tableFile = join(root, ORG_ACTIONS_FILE);
    if (actionTables.has(tableFile)) return actionTables.get(tableFile);
    const table = load(tableFile)?.objects.get(ORG_ACTIONS_TABLE);
    const keys = new Set();
    for (const p of table?.properties ?? []) {
      // Plain `key: [...]` entries only: a spread or computed name can't be read, so none count.
      if (!ts.isPropertyAssignment(p) || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) {
        keys.clear();
        break;
      }
      keys.add(p.name.text);
    }
    actionTables.set(tableFile, keys);
    return keys;
  }

  /**
   * The organization guard the handler `fn` (defined in `file`) opens with, proven from source,
   * as `{ action, guard }`, or null.
   */
  function orgGuardOf(file, fn) {
    const body = fn && effectiveBody(file, fn);
    if (!body) return null;
    const opening = ts.isBlock(body) ? openingGuard(file, body) : guardOnSpine(file, body, false);
    if (!opening) return null;
    const { hit, awaited, call } = opening;
    for (const s of inlineSteps(body)) {
      if (s === awaited || s === call) continue;
      if (s.getStart() < call.getStart() && !contains(s, call)) return null; // ran before the guard
      if (s.getStart() > call.getStart() && contains(call, s)) return null; // runs in its arguments
    }
    const arg = unwrap(call.arguments[hit.spec.actionArgument]);
    if (!arg || !ts.isStringLiteralLike(arg)) return null;
    if (!actionsFor(hit.file, hit.specFile).has(arg.text)) return null;
    return { action: arg.text, guard: hit.name };
  }

  return { orgGuardOf };
}
