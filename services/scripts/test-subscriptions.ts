// Every Pub/Sub subscriber a test waits on is registered in that test process (ACA-2934).
//
// `encore test` registers a Subscription only when the test process imports the module that
// declares it. A suite that publishes into another service without importing that service's
// subscriber module got no delivery at all: it could pass without testing its assertion, or time
// out (ACA-2929: grant-changed and audit-recorded delivered 0 in two whole train runs).
//
// The guard has two halves, both here so the pure tests can drive them:
//
// - `subscriberMap(root)` reads the app source once (vite.config.ts, main process) and maps each
//   topic NAME to the modules that declare a `new Subscription(<that topic>, …)`. A topic is
//   followed through imports, `import * as`, aliases and re-exports; anything it cannot follow is
//   listed in `unresolved`, and test-subscriptions.test.ts fails while that list is not empty.
// - `installSubscriberGuard()` runs in every test process under the Encore runtime
//   (test-subscriptions.setup.ts). Before a topic's first publish in the process it imports that
//   topic's subscriber modules, then checks each of them really registered a subscription. A
//   module that fails to import, or registers nothing, is a loud failure: the publish throws AND
//   the test fails in afterEach, so a caller that swallows publish errors cannot hide it.
//
// Only the subscribers of topics a test actually publishes are loaded, not the whole app (loading
// every subscriber module takes minutes; see lib/seed/coverage.test.ts), so every waiting style
// (vi.waitFor, a sleep, a poll loop) is covered without a list anyone has to remember.
// Plain TypeScript (erasable syntax only), like test-shards.ts, so vite.config.ts can import it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/** Directories under services/ that never hold app modules. */
const SKIP_DIRS = new Set(["node_modules", "encore.gen", "scripts"]);

/** Topic name → subscriber modules, as the test processes receive it (JSON-safe). */
export type SubscribersByTopic = Record<string, string[]>;

/** The result of reading the app source for Topic and Subscription declarations. */
export interface SubscriberMap {
  /** Topic name → absolute paths of the modules declaring a Subscription to it, sorted. */
  byTopic: SubscribersByTopic;
  /** Subscriptions whose topic could not be followed to a `new Topic("…")`, as `file:line`. */
  unresolved: string[];
  /** Absolute paths of every module that declares at least one Subscription, sorted. */
  modules: string[];
}

interface ParsedModule {
  /** Local binding → topic name, for `const x = new Topic("name", …)`. */
  topics: Map<string, string>;
  /** Local binding → the import it came from. */
  imports: Map<string, { spec: string; name: string }>;
  /** Local namespace binding → module specifier (`import * as ns from "…"`). */
  namespaces: Map<string, string>;
  /** Exported name → local binding. */
  exports: Map<string, string>;
  /** `export { a as b } from "…"` (exported name → imported name) and `export * from "…"`. */
  reexports: { spec: string; names: Map<string, string> | "*" }[];
  /** The first argument of each `new Subscription(…)`, with its line. */
  subscriptions: { arg: ts.Expression; line: number }[];
}

function isNamed(expr: ts.Expression, name: string): boolean {
  if (ts.isIdentifier(expr)) return expr.text === name;
  return ts.isPropertyAccessExpression(expr) && expr.name.text === name;
}

function parseModule(file: string): ParsedModule {
  const text = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const parsed: ParsedModule = {
    topics: new Map(),
    imports: new Map(),
    namespaces: new Map(),
    exports: new Map(),
    reexports: [],
    subscriptions: [],
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings))
        parsed.namespaces.set(bindings.name.text, spec);
      if (bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          parsed.imports.set(el.name.text, { spec, name: (el.propertyName ?? el.name).text });
        }
      }
    } else if (ts.isExportDeclaration(node)) {
      const spec =
        node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
          ? node.moduleSpecifier.text
          : null;
      const clause = node.exportClause;
      if (spec && !clause) parsed.reexports.push({ spec, names: "*" });
      else if (clause && ts.isNamedExports(clause)) {
        const names = new Map<string, string>();
        for (const el of clause.elements)
          names.set(el.name.text, (el.propertyName ?? el.name).text);
        if (spec) parsed.reexports.push({ spec, names });
        else for (const [exported, local] of names) parsed.exports.set(exported, local);
      }
    } else if (ts.isVariableStatement(node)) {
      const exported = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
      for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        if (exported) parsed.exports.set(decl.name.text, decl.name.text);
        const init = decl.initializer;
        const first = init && ts.isNewExpression(init) ? init.arguments?.[0] : undefined;
        if (init && ts.isNewExpression(init) && isNamed(init.expression, "Topic") && first) {
          if (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) {
            parsed.topics.set(decl.name.text, first.text);
          }
        }
      }
    } else if (ts.isNewExpression(node) && isNamed(node.expression, "Subscription")) {
      const arg = node.arguments?.[0];
      if (arg) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        parsed.subscriptions.push({ arg, line });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return parsed;
}

/** Resolve a relative module specifier to a .ts file, or null for a package / missing file. */
function resolveSpec(fromFile: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const stem = base.replace(/\.(m?js|ts)$/, "");
  for (const candidate of [`${stem}.ts`, path.join(base, "index.ts")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSources(full));
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Read the app under `root` (services/) and map every topic name to the modules that subscribe
 * to it. Test files, `scripts/`, `encore.gen/` and `node_modules/` are skipped.
 */
export function subscriberMap(root: string): SubscriberMap {
  const cache = new Map<string, ParsedModule>();
  const parse = (file: string): ParsedModule => {
    let parsed = cache.get(file);
    if (!parsed) {
      parsed = parseModule(file);
      cache.set(file, parsed);
    }
    return parsed;
  };

  // Follow an exported name of `file` to a topic name (through re-exports), or null.
  const topicOfExport = (file: string, name: string, seen: Set<string>): string | null => {
    const key = `${file}#${name}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const mod = parse(file);
    const local = mod.exports.get(name);
    if (local !== undefined) {
      const found = topicOfLocal(file, local, seen);
      if (found) return found;
    }
    for (const re of mod.reexports) {
      const target = resolveSpec(file, re.spec);
      if (!target) continue;
      if (re.names === "*") {
        const found = topicOfExport(target, name, seen);
        if (found) return found;
      } else {
        const imported = re.names.get(name);
        if (imported === undefined) continue;
        const found = topicOfExport(target, imported, seen);
        if (found) return found;
      }
    }
    return null;
  };

  // Follow a local binding of `file` to a topic name, or null.
  const topicOfLocal = (file: string, local: string, seen: Set<string>): string | null => {
    const mod = parse(file);
    const own = mod.topics.get(local);
    if (own !== undefined) return own;
    const imp = mod.imports.get(local);
    if (!imp) return null;
    const target = resolveSpec(file, imp.spec);
    return target ? topicOfExport(target, imp.name, seen) : null;
  };

  const topicOfArg = (file: string, arg: ts.Expression): string | null => {
    const mod = parse(file);
    if (ts.isIdentifier(arg)) return topicOfLocal(file, arg.text, new Set());
    if (ts.isPropertyAccessExpression(arg) && ts.isIdentifier(arg.expression)) {
      const spec = mod.namespaces.get(arg.expression.text);
      const target = spec ? resolveSpec(file, spec) : null;
      return target ? topicOfExport(target, arg.name.text, new Set()) : null;
    }
    return null;
  };

  const byTopic = new Map<string, Set<string>>();
  const unresolved: string[] = [];
  const modules = new Set<string>();
  for (const file of listSources(root)) {
    // Cheap text check first: only a few hundred of the files declare anything.
    if (!readFileSync(file, "utf8").includes("Subscription(")) continue;
    for (const sub of parse(file).subscriptions) {
      modules.add(file);
      const topic = topicOfArg(file, sub.arg);
      if (topic === null) {
        unresolved.push(`${path.relative(root, file).split(path.sep).join("/")}:${sub.line}`);
        continue;
      }
      let set = byTopic.get(topic);
      if (!set) byTopic.set(topic, (set = new Set()));
      set.add(file);
    }
  }
  const sortedTopics = [...byTopic.keys()].sort();
  return {
    byTopic: Object.fromEntries(sortedTopics.map((t) => [t, [...byTopic.get(t)!].sort()])),
    unresolved: unresolved.sort(),
    modules: [...modules].sort(),
  };
}

/**
 * The two classes of `encore.dev/pubsub` the guard patches. Typed loosely on purpose: the patched
 * members (`Subscription#startSubscribing`, `#topic`) are private in Encore's types, and the pure
 * tests pass stand-in classes.
 */
export interface PubSubClasses {
  Topic: { prototype: object };
  Subscription: { prototype: object };
}

/** What `installSubscriberGuard` hands back to the setup file. */
export interface SubscriberGuard {
  /** Topic names with at least one subscription registered in this process. */
  registered: ReadonlySet<string>;
  /** Guard failures not yet reported; `takeFailures()` empties the list. */
  takeFailures(): string[];
  /** Load (once) and check the subscribers of `topic`; rejects when they are broken. */
  ensureSubscribers(topic: string): Promise<void>;
}

const INSTALLED = Symbol.for("academorix.test-subscriber-guard");

type Marked = Record<symbol, SubscriberGuard | undefined>;
type StartSubscribing = (this: { topic?: { name: string } }) => void;
type Publish = (this: { name?: string }, msg: object) => Promise<string>;

/**
 * Patch `Subscription` to record what registers in this process and `Topic.publish` to load and
 * check a topic's subscriber modules before its first publish. `load` imports one module (the
 * setup file passes `(m) => import(m)`). Installing twice in one process is a no-op that returns
 * the first guard. Every publish of a topic whose subscribers failed throws and is also queued
 * for `takeFailures()`, so a caller that swallows publish errors still fails its test.
 */
export function installSubscriberGuard(
  classes: PubSubClasses,
  byTopic: SubscribersByTopic,
  load: (module: string) => Promise<unknown>,
): SubscriberGuard {
  const marked = classes.Topic.prototype as unknown as Marked;
  const existing = marked[INSTALLED];
  if (existing) return existing;

  const registered = new Set<string>();
  const failures: string[] = [];
  const problems = new Map<string, Promise<string[]>>();

  const subProto = classes.Subscription.prototype as unknown as {
    startSubscribing: StartSubscribing;
  };
  const startSubscribing = subProto.startSubscribing;
  subProto.startSubscribing = function () {
    if (this.topic?.name) registered.add(this.topic.name);
    return startSubscribing.call(this);
  };

  // The problems of one topic's subscribers, worked out once per process.
  const problemsOf = (topic: string): Promise<string[]> => {
    let p = problems.get(topic);
    if (!p) {
      p = (async () => {
        const found: string[] = [];
        const modules = byTopic[topic] ?? [];
        for (const m of modules) {
          try {
            await load(m);
          } catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            found.push(`topic "${topic}": importing subscriber module ${m} failed: ${why}`);
          }
        }
        if (modules.length > 0 && !registered.has(topic)) {
          found.push(
            `topic "${topic}": no subscription registered in this test process after importing ` +
              `${modules.join(", ")}; a message published now reaches nobody`,
          );
        }
        return found;
      })();
      problems.set(topic, p);
    }
    return p;
  };

  const topicProto = classes.Topic.prototype as unknown as { publish: Publish };
  const publish = topicProto.publish;
  topicProto.publish = async function (msg) {
    if (this.name) {
      const found = await problemsOf(this.name);
      if (found.length > 0) {
        failures.push(...found);
        throw new Error(`ACA-2934 subscriber guard: ${found.join("; ")}`);
      }
    }
    return publish.call(this, msg);
  };

  const guard: SubscriberGuard = {
    registered,
    takeFailures: () => failures.splice(0, failures.length),
    ensureSubscribers: async (topic) => {
      const found = await problemsOf(topic);
      if (found.length > 0) throw new Error(`ACA-2934 subscriber guard: ${found.join("; ")}`);
    },
  };
  marked[INSTALLED] = guard;
  return guard;
}
