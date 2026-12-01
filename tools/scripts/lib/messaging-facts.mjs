// Whether an endpoint's handler sends through Messages (ACA-2721, threat SL): it reaches the
// Messages service client (`import { messaging } from "~encore/clients"`), directly or through
// functions of its own file and of relatively imported files, to a fixed depth. Read with the
// TypeScript parser only (no type checker), like lib/handler-facts.mjs. The MCP manifest refuses
// every write that does (`message_send`): a message the model starts or writes is a message send,
// whatever the endpoint is called (`studio.sendStudioPlanToCoaches`).
//
// It fails closed: a source it can't read, or a line with no `api(...)` call, counts as a send.
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

const API_CALLEES = new Set(["api", "api.raw", "api.streamIn", "api.streamOut", "api.streamInOut"]);
/** The module Encore generates the service clients in. */
export const CLIENTS_MODULE = "~encore/clients";
/** The Messages service's client. */
export const MESSAGING_CLIENT = "messaging";
const MAX_DEPTH = 4;

/**
 * A reader over source files. `root` resolves the inventory's repo-relative `source`; `read(path)`
 * returns the text or undefined (the default reads the disk). Parsed files are cached.
 */
export function createMessagingReader(ts, { root = "", read } = {}) {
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

  function resolveRelative(fromFile, spec) {
    const base = resolve(dirname(fromFile), spec);
    for (const c of [`${base}.ts`, join(base, "index.ts")]) if (readText(c) !== undefined) return c;
    return null;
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
    const clients = new Set(); // local names bound to the Messages client
    const clientNamespaces = new Set(); // `import * as c from "~encore/clients"`
    const apiCalls = new Map(); // 1-based line -> call node
    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name) functions.set(st.name.text, st);
      else if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations)
          if (
            ts.isIdentifier(d.name) &&
            d.initializer &&
            (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))
          )
            functions.set(d.name.text, d.initializer);
      } else if (
        ts.isImportDeclaration(st) &&
        ts.isStringLiteral(st.moduleSpecifier) &&
        st.importClause &&
        !st.importClause.isTypeOnly
      ) {
        const spec = st.moduleSpecifier.text;
        const named = st.importClause.namedBindings;
        if (spec === CLIENTS_MODULE) {
          if (named && ts.isNamespaceImport(named)) clientNamespaces.add(named.name.text);
          if (named && ts.isNamedImports(named))
            for (const el of named.elements)
              if (!el.isTypeOnly && (el.propertyName ?? el.name).text === MESSAGING_CLIENT)
                clients.add(el.name.text);
        } else if (spec.startsWith(".")) {
          const target = resolveRelative(file, spec);
          if (target && named && ts.isNamedImports(named))
            for (const el of named.elements)
              if (!el.isTypeOnly)
                imports.set(el.name.text, {
                  file: target,
                  name: (el.propertyName ?? el.name).text,
                });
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
    const entry = { functions, imports, clients, clientNamespaces, apiCalls };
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
        ts.isPropertySignature(p)) &&
      p.name === n
    )
      return false;
    return true;
  }

  /** Whether `node` (in `file`) reaches the Messages client, following local and imported functions. */
  function reaches(file, node, depth, seen) {
    const entry = load(file);
    if (!entry) return false;
    let found = false;
    const follow = (target, name) => {
      const id = `${target}#${name}`;
      if (seen.has(id) || depth >= MAX_DEPTH) return false;
      seen.add(id);
      const fn = load(target)?.functions.get(name);
      return Boolean(fn) && reaches(target, fn, depth + 1, seen);
    };
    const visit = (n) => {
      if (found) return;
      if (
        ts.isPropertyAccessExpression(n) &&
        ts.isIdentifier(n.expression) &&
        entry.clientNamespaces.has(n.expression.text) &&
        n.name.text === MESSAGING_CLIENT
      ) {
        found = true;
        return;
      }
      if (ts.isIdentifier(n) && isReference(n)) {
        if (entry.clients.has(n.text)) {
          found = true;
          return;
        }
        if (entry.functions.has(n.text) && follow(file, n.text)) {
          found = true;
          return;
        }
        const imported = entry.imports.get(n.text);
        if (imported && follow(imported.file, imported.name)) {
          found = true;
          return;
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
    return found;
  }

  /**
   * Whether the endpoint declared at `source` (`services/x/y/api.ts:12`, the inventory's `source`)
   * sends through Messages. A source it can't read counts as a send (fail closed).
   */
  return function sendsThroughMessages(source) {
    const m = /^(.*):(\d+)$/.exec(typeof source === "string" ? source : "");
    if (!m) return true;
    const file = isAbsolute(m[1]) ? m[1] : join(root, m[1]);
    const entry = load(file);
    const call = entry?.apiCalls.get(Number(m[2]));
    if (!call) return true;
    return reaches(file, call, 0, new Set());
  };
}
