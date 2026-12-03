// Whether an endpoint's handler sends through Messages (ACA-2721, threat SL; made handler-level
// and fail-closed by ACA-3041): it reaches the Messages service client
// (`import { messaging } from "~encore/clients"`) from its own `api(...)` call, through the
// functions, constants and classes it references in its own file, in relatively imported files and
// in the shared service library (`#lib/*`). Read with the TypeScript parser only (no type checker),
// like lib/handler-facts.mjs. The MCP manifest refuses every write that does (`message_send`): a
// message the model starts or writes is a message send, whatever the endpoint is called
// (`studio.sendStudioPlanToCoaches`).
//
// Handler-level, not file-level: what the action file imports does not count, only what the
// handler's own call graph reaches. A finance or people action file can import a helper that sends
// without every endpoint in it becoming a send (batch 18, 2 Dec: four writes dropped because their
// file gained an import).
//
// It fails closed. Each answer is one of three verdicts (`decide`):
//   send       the call graph reaches the Messages client
//   none       it was read to the end and doesn't
//   undecided  something on the way couldn't be read: the source or its `api(...)` line, an
//              import whose file is missing, a name its file doesn't declare, a dynamic import of
//              a computed path, or a call graph deeper than MAX_DEPTH
// A module used whole (a dynamic `import("./x")`, a namespace passed on as a value) is read whole:
// every name it declares is followed.
// `undecided` counts as a send (the reader's boolean answer is true), so the write is refused.
//
// Bare package imports (`@academorix/db`, `encore.dev/api`, `zod` …) are not followed: workspace
// packages hold no service client. Type positions are skipped (a type can't send).
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

const API_CALLEES = new Set(["api", "api.raw", "api.streamIn", "api.streamOut", "api.streamInOut"]);
/** The module Encore generates the service clients in. */
export const CLIENTS_MODULE = "~encore/clients";
/** The Messages service's client. */
export const MESSAGING_CLIENT = "messaging";
/** The longest call chain followed; a longer one is undecided (refused). */
export const MAX_DEPTH = 32;
/** Path aliases the services use (services/tsconfig.json `paths`), repo-relative. */
export const DEFAULT_ALIASES = Object.freeze({ "#lib/": "services/platform/service-kit/" });

/** An import of data or an asset, not code. */
const DATA_FILE = /\.(json|css|svg|png|jpe?g|txt|md|html)$/i;
/** A declared name with nothing to follow (an interface, a type alias). */
const TYPE_ONLY = Symbol("type-only");

/**
 * A reader over source files. `root` resolves the inventory's repo-relative `source`; `read(path)`
 * returns the text or undefined (the default reads the disk); `aliases` maps an import prefix to a
 * repo-relative folder. Parsed files are cached.
 *
 * The returned function answers `true` (a send, or undecided) or `false`; its `decide(source)`
 * gives `{ verdict: "send" | "none" | "undecided", reason }`.
 */
export function createMessagingReader(ts, { root = "", read, aliases = DEFAULT_ALIASES } = {}) {
  const texts = new Map();
  const readText = (p) => {
    if (texts.has(p)) return texts.get(p);
    let text;
    if (read) text = read(p);
    else
      try {
        text = readFileSync(p, "utf8");
      } catch {
        text = undefined;
      }
    texts.set(p, text);
    return text;
  };
  const cache = new Map();

  /**
   * Where an import specifier points: `{ kind: "file", file }`, `{ kind: "missing", spec }` (a
   * relative or aliased file that can't be read) or `{ kind: "external" }` (a package).
   */
  function resolveSpec(fromFile, spec) {
    let base = null;
    if (spec.startsWith(".")) base = resolve(dirname(fromFile), spec);
    else
      for (const [prefix, dir] of Object.entries(aliases))
        if (spec.startsWith(prefix)) {
          base = join(root, dir, spec.slice(prefix.length));
          break;
        }
    // Data and assets (`./x.json`, `./logo.svg`) hold no code: nothing to follow.
    if (base === null || DATA_FILE.test(base)) return { kind: "external" };
    const stem = base.replace(/\.(m?js|tsx?)$/, "");
    for (const c of [`${stem}.ts`, `${stem}.tsx`, join(stem, "index.ts"), base])
      if (readText(c) !== undefined) return { kind: "file", file: c };
    return { kind: "missing", spec };
  }

  function hasModifier(node, kind) {
    return (ts.canHaveModifiers?.(node) ? ts.getModifiers(node) : node.modifiers)?.some(
      (m) => m.kind === kind,
    );
  }

  function bindingNames(name, out = []) {
    if (ts.isIdentifier(name)) out.push(name.text);
    else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name))
      for (const el of name.elements) if (!ts.isOmittedExpression(el)) bindingNames(el.name, out);
    return out;
  }

  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const text = readText(file);
    if (text === undefined) {
      cache.set(file, null);
      return null;
    }
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const decls = new Map(); // declared name -> node to read (TYPE_ONLY: nothing to read)
    const localExports = new Map(); // `export { a as b }` -> b: a
    const imports = new Map(); // local name -> { target, name }
    const external = new Set(); // local names imported from a package (nothing to follow)
    const namespaces = new Map(); // `import * as h from "./h"` -> h: target
    const reexports = new Map(); // `export { a as b } from "./x"` -> b: { target, name }
    const stars = []; // `export * from "./x"` targets
    const clients = new Set(); // local names bound to the Messages client
    const clientNamespaces = new Set(); // `import * as c from "~encore/clients"`
    const apiCalls = new Map(); // 1-based line -> call node
    const isDefault = (st) => hasModifier(st, ts.SyntaxKind.DefaultKeyword);
    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) {
        if (st.name) decls.set(st.name.text, st);
        if (isDefault(st)) decls.set("default", st);
      } else if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) {
        // A type sharing a value's name (`const X = z.object(); type X = …`) never hides the value.
        if (!decls.has(st.name.text)) decls.set(st.name.text, TYPE_ONLY);
      } else if (ts.isModuleDeclaration(st) && ts.isIdentifier(st.name)) {
        decls.set(st.name.text, st);
      } else if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations)
          for (const n of bindingNames(d.name)) decls.set(n, d.initializer ?? d);
      } else if (ts.isExportAssignment(st)) {
        decls.set("default", st.expression);
      } else if (ts.isExportDeclaration(st)) {
        if (st.isTypeOnly) continue;
        const target =
          st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)
            ? resolveSpec(file, st.moduleSpecifier.text)
            : null;
        if (!st.exportClause) {
          if (target) stars.push(target);
        } else if (ts.isNamedExports(st.exportClause)) {
          for (const el of st.exportClause.elements) {
            if (el.isTypeOnly) continue;
            const from = (el.propertyName ?? el.name).text;
            if (target) reexports.set(el.name.text, { target, name: from });
            else localExports.set(el.name.text, from);
          }
        } else if (ts.isNamespaceExport(st.exportClause) && target) {
          reexports.set(st.exportClause.name.text, { target, name: "*" });
        }
      } else if (
        ts.isImportDeclaration(st) &&
        ts.isStringLiteral(st.moduleSpecifier) &&
        st.importClause &&
        !st.importClause.isTypeOnly
      ) {
        const spec = st.moduleSpecifier.text;
        const clause = st.importClause;
        const named = clause.namedBindings;
        if (spec === CLIENTS_MODULE) {
          if (named && ts.isNamespaceImport(named)) clientNamespaces.add(named.name.text);
          if (named && ts.isNamedImports(named))
            for (const el of named.elements)
              if (!el.isTypeOnly && (el.propertyName ?? el.name).text === MESSAGING_CLIENT)
                clients.add(el.name.text);
          continue;
        }
        const target = resolveSpec(file, spec);
        if (target.kind === "external") {
          if (clause.name) external.add(clause.name.text);
          if (named && ts.isNamespaceImport(named)) external.add(named.name.text);
          if (named && ts.isNamedImports(named))
            for (const el of named.elements) external.add(el.name.text);
          continue;
        }
        if (clause.name) imports.set(clause.name.text, { target, name: "default" });
        if (named && ts.isNamespaceImport(named)) namespaces.set(named.name.text, target);
        if (named && ts.isNamedImports(named))
          for (const el of named.elements)
            if (!el.isTypeOnly)
              imports.set(el.name.text, { target, name: (el.propertyName ?? el.name).text });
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
    const entry = {
      decls,
      localExports,
      imports,
      external,
      namespaces,
      reexports,
      stars,
      clients,
      clientNamespaces,
      apiCalls,
    };
    cache.set(file, entry);
    return entry;
  }

  /** Whether an identifier is a reference (not a member name `x.messaging` or a property key). */
  function isReference(n) {
    const p = n.parent;
    if (!p) return true;
    if (ts.isPropertyAccessExpression(p) && p.name === n) return false;
    if (
      (ts.isPropertyAssignment(p) ||
        ts.isPropertyDeclaration(p) ||
        ts.isMethodDeclaration(p) ||
        ts.isPropertySignature(p) ||
        ts.isGetAccessorDeclaration(p) ||
        ts.isSetAccessorDeclaration(p) ||
        ts.isEnumMember(p)) &&
      p.name === n
    )
      return false;
    if ((ts.isBreakOrContinueStatement(p) || ts.isLabeledStatement(p)) && p.label === n)
      return false;
    if ((ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) && p.propertyName === n) return false;
    return true;
  }

  /**
   * Run one question over the call graph. `st` collects the first undecided reason; the answer is
   * true when the Messages client is reached.
   */
  function reaches(file, node, depth, st) {
    const entry = load(file);
    if (!entry) {
      st.undecided ??= `can't read ${file}`;
      return false;
    }
    let found = false;
    const visit = (n) => {
      if (found) return;
      // A type can't send: `req: Foo`, `as never`, `Promise<Bar>`.
      if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return;
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        // `await import("./x")`: whatever the module declares may be called.
        const arg = n.arguments[0];
        if (!arg || !ts.isStringLiteralLike(arg)) {
          st.undecided ??= `dynamic import of a computed path in ${file}`;
        } else if (followModule(resolveSpec(file, arg.text), depth, st)) {
          found = true;
          return;
        }
      }
      if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression)) {
        const ns = n.expression.text;
        if (entry.clientNamespaces.has(ns) && n.name.text === MESSAGING_CLIENT) {
          found = true;
          return;
        }
        const target = entry.namespaces.get(ns);
        if (target) {
          if (follow(target, n.name.text, depth, st)) found = true;
          return; // the namespace itself is read through its member
        }
      }
      if (ts.isIdentifier(n) && isReference(n)) {
        if (entry.clients.has(n.text)) {
          found = true;
          return;
        }
        if (entry.namespaces.has(n.text)) {
          // The namespace passed on as a value: whatever the module declares may be called.
          if (followModule(entry.namespaces.get(n.text), depth, st)) found = true;
          return;
        }
        if (entry.decls.has(n.text) || entry.localExports.has(n.text)) {
          if (follow({ kind: "file", file }, n.text, depth, st)) found = true;
          return;
        }
        const imported = entry.imports.get(n.text);
        if (imported && follow(imported.target, imported.name, depth, st)) {
          found = true;
          return;
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
    return found;
  }

  /** Follow `name` as `target` exports it: its declaration, a re-export, or a star export. */
  function follow(target, name, depth, st) {
    if (target.kind === "external") return false;
    if (target.kind === "missing") {
      st.undecided ??= `can't resolve ${target.spec}`;
      return false;
    }
    const id = `${target.file}#${name}`;
    if (st.seen.has(id)) return false;
    if (depth >= MAX_DEPTH) {
      st.undecided ??= `call graph deeper than ${MAX_DEPTH} at ${id}`;
      return false;
    }
    st.seen.add(id);
    const entry = load(target.file);
    if (!entry) {
      st.undecided ??= `can't read ${target.file}`;
      return false;
    }
    // `export * as ns from "./x"`: the whole module is the value.
    if (name === "*") return followModule(target, depth + 1, st);
    const decl = entry.decls.get(name);
    if (decl === TYPE_ONLY) return false;
    if (decl) return reaches(target.file, decl, depth + 1, st);
    const local = entry.localExports.get(name);
    if (local !== undefined) {
      if (entry.decls.has(local)) return follow(target, local, depth + 1, st);
      const imported = entry.imports.get(local);
      if (imported) return follow(imported.target, imported.name, depth + 1, st);
      if (entry.clients.has(local)) return true;
      // `import { X } from "@academorix/domain"; export { X }`: a package's, nothing to follow.
      if (entry.external.has(local)) return false;
    }
    const re = entry.reexports.get(name);
    if (re) return follow(re.target, re.name, depth + 1, st);
    const imported = entry.imports.get(name);
    if (imported) return follow(imported.target, imported.name, depth + 1, st);
    for (const star of entry.stars) {
      if (star.kind !== "file") {
        if (star.kind === "missing") st.undecided ??= `can't resolve ${star.spec}`;
        continue;
      }
      if (declares(star.file, name, new Set())) return follow(star, name, depth + 1, st);
    }
    st.undecided ??= `${name} is not declared in ${target.file}`;
    return false;
  }

  /**
   * Whether anything a module declares or re-exports reaches the Messages client: for a module
   * used whole (a dynamic import, a namespace passed as a value).
   */
  function followModule(target, depth, st) {
    if (target.kind === "external") return false;
    if (target.kind === "missing") {
      st.undecided ??= `can't resolve ${target.spec}`;
      return false;
    }
    const id = `${target.file}#*`;
    if (st.seen.has(id)) return false;
    if (depth >= MAX_DEPTH) {
      st.undecided ??= `call graph deeper than ${MAX_DEPTH} at ${id}`;
      return false;
    }
    st.seen.add(id);
    const entry = load(target.file);
    if (!entry) {
      st.undecided ??= `can't read ${target.file}`;
      return false;
    }
    const names = [...entry.decls.keys(), ...entry.localExports.keys(), ...entry.reexports.keys()];
    for (const name of names) if (follow(target, name, depth + 1, st)) return true;
    for (const star of entry.stars) if (followModule(star, depth + 1, st)) return true;
    return false;
  }

  /** Whether `file` (or a file it star-exports) declares or re-exports `name`. */
  function declares(file, name, seen) {
    if (seen.has(file)) return false;
    seen.add(file);
    const entry = load(file);
    if (!entry) return false;
    if (entry.decls.has(name) || entry.localExports.has(name) || entry.reexports.has(name))
      return true;
    return entry.stars.some((s) => s.kind === "file" && declares(s.file, name, seen));
  }

  /**
   * The verdict for the endpoint declared at `source` (`services/x/y/api.ts:12`, the inventory's
   * `source`): `{ verdict, reason }`.
   */
  function decide(source) {
    const m = /^(.*):(\d+)$/.exec(typeof source === "string" ? source : "");
    if (!m) return { verdict: "undecided", reason: "no source line" };
    const file = isAbsolute(m[1]) ? m[1] : join(root, m[1]);
    const entry = load(file);
    if (!entry) return { verdict: "undecided", reason: `can't read ${m[1]}` };
    const call = entry.apiCalls.get(Number(m[2]));
    if (!call) return { verdict: "undecided", reason: `no api(...) call at ${source}` };
    const st = { seen: new Set(), undecided: null };
    if (reaches(file, call, 0, st)) return { verdict: "send", reason: null };
    if (st.undecided) return { verdict: "undecided", reason: st.undecided };
    return { verdict: "none", reason: null };
  }

  /**
   * Whether the endpoint declared at `source` sends through Messages. Undecided counts as a send
   * (fail closed).
   */
  function sendsThroughMessages(source) {
    return decide(source).verdict !== "none";
  }
  sendsThroughMessages.decide = decide;
  return sendsThroughMessages;
}
