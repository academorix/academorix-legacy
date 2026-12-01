// Academorix file contract:
// Purpose: reads the Encore resources a service declares (database, topic, subscription, cron job, cache keyspace, bucket, secret) from its source, so a move can be proved to keep every resource name byte-identical.
// Boundary: read-only, TypeScript syntax only (no type information); a name that is not a string literal is recorded as the source text of its expression.
// Runtime: node
// Governing contract: .generated/structure/services-resources.before.json and .after.json must be identical
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const toolRepo = resolve(here, "../../../../../../..");
let tsModule;
/** The workspace TypeScript, loaded once. */
export function loadTypescript() {
  tsModule ??= createRequire(join(toolRepo, "apps/academorix/journeys/package.json"))("typescript");
  return tsModule;
}

/** Resource kinds in the order the inventory lists them. */
export const KINDS = ["database", "topic", "subscription", "cron", "keyspace", "bucket", "secret"];

const NEW_KIND = {
  SQLDatabase: "database",
  Topic: "topic",
  Subscription: "subscription",
  CronJob: "cron",
  Bucket: "bucket",
};

/** The kind of a `new X(...)` / `secret(...)` expression, or null. */
function kindOfExpression(ts, node) {
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
    const name = node.expression.text;
    if (NEW_KIND[name]) return NEW_KIND[name];
    if (name.endsWith("Keyspace")) return "keyspace";
  }
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "secret"
  )
    return "secret";
  return null;
}

/** The unwrapped initializer: strips `as`, `satisfies` and parentheses. */
function unwrap(ts, node) {
  let n = node;
  while (
    n &&
    (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n))
  )
    n = n.expression;
  return n;
}

/**
 * The statements of a source text that declare Encore resources at the top level.
 * `pure` is the one kind that every statement of the file belongs to (imports and type declarations aside), else null.
 * @returns `{ pure: string | null, decls: [{ kind, name, exported, start, end, text }] }`
 */
export function declarationKinds(text) {
  const ts = loadTypescript();
  const sf = ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const decls = [];
  let other = 0;
  const kinds = new Set();
  for (const st of sf.statements) {
    if (
      ts.isImportDeclaration(st) ||
      ts.isInterfaceDeclaration(st) ||
      ts.isTypeAliasDeclaration(st)
    )
      continue;
    if (ts.isVariableStatement(st)) {
      const exported = !!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      let all = st.declarationList.declarations.length > 0;
      for (const d of st.declarationList.declarations) {
        const init = d.initializer && unwrap(ts, d.initializer);
        const kind = init && kindOfExpression(ts, init);
        if (kind && ts.isIdentifier(d.name)) {
          kinds.add(kind);
          decls.push({
            kind,
            name: d.name.text,
            exported,
            single: st.declarationList.declarations.length === 1,
            start: st.getStart(sf),
            end: st.getEnd(),
          });
        } else all = false;
      }
      if (!all) other++;
      continue;
    }
    if (ts.isExpressionStatement(st)) {
      const e = unwrap(ts, st.expression);
      const kind = kindOfExpression(ts, e);
      if (kind) {
        kinds.add(kind);
        decls.push({
          kind,
          name: null,
          exported: false,
          single: true,
          start: st.getStart(sf),
          end: st.getEnd(),
        });
        continue;
      }
    }
    other++;
  }
  return { pure: other === 0 && kinds.size === 1 ? [...kinds][0] : null, decls };
}

const SKIP = new Set(["node_modules", "encore.gen", ".encore", "dist", ".turbo", "__snapshots__"]);

function* tsFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* tsFiles(p);
    else if (
      /\.(?:ts|tsx)$/.test(e.name) &&
      !/\.(?:test|spec)\.tsx?$/.test(e.name) &&
      !e.name.endsWith(".d.ts")
    )
      yield p;
  }
}

/** The name argument of a resource expression, as a string literal value or its source text. */
function nameOf(ts, sf, node, kind) {
  const arg = kind === "subscription" ? node.arguments?.[1] : node.arguments?.[0];
  if (kind === "keyspace") {
    const opts = node.arguments?.[1];
    if (opts && ts.isObjectLiteralExpression(opts)) {
      for (const p of opts.properties) {
        if (ts.isPropertyAssignment(p) && p.name.getText(sf) === "keyPattern") {
          const v = p.initializer;
          return ts.isStringLiteralLike(v) ? v.text : `<expr>${v.getText(sf)}`;
        }
      }
    }
    return "<no keyPattern>";
  }
  if (!arg) return "<none>";
  return ts.isStringLiteralLike(arg) ? arg.text : `<expr>${arg.getText(sf)}`;
}

/** Where the shared services code sits: `lib` before the products pass, `platform/service-kit` after it. */
const SHARED_KIT = new Set(["lib", "platform/service-kit"]);

/**
 * The resource inventory of the services folder: for each service, every resource name by kind (sorted, unique).
 * The shared services code is listed as a service of its own (the shared cache cluster lives there).
 * With `byName`, a service is keyed by its folder name alone (`people`, not `academy/people`) and the shared code as `service-kit`, so
 * the inventory of a tree before and after a move between folders compares byte for byte.
 */
export function resourceInventory(repo, { byName = false } = {}) {
  const ts = loadTypescript();
  const base = join(repo, "services");
  const result = {};
  const roots = [];
  for (const d of readdirSync(base, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name === "node_modules") continue;
    const sub = join(base, d.name);
    if (d.name === "lib" || d.name === "scripts") roots.push([d.name, sub]);
    else
      for (const s of readdirSync(sub, { withFileTypes: true }))
        if (s.isDirectory() && s.name !== "node_modules")
          roots.push([`${d.name}/${s.name}`, join(sub, s.name)]);
  }
  const keyOf = (key) =>
    !byName ? key : SHARED_KIT.has(key) ? "service-kit" : key.split("/").at(-1);
  for (const [key, dir] of roots.sort((a, b) => keyOf(a[0]).localeCompare(keyOf(b[0])))) {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) continue;
    const found = Object.fromEntries(KINDS.map((k) => [k, new Set()]));
    for (const file of tsFiles(dir)) {
      const text = readFileSync(file, "utf8");
      if (
        !/\b(?:SQLDatabase|Topic|Subscription|CronJob|[A-Za-z]*Keyspace|Bucket|secret)\b/.test(text)
      )
        continue;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const visit = (node) => {
        const kind = kindOfExpression(ts, node);
        if (kind) found[kind].add(nameOf(ts, sf, node, kind));
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    const entry = {};
    for (const k of KINDS) if (found[k].size) entry[k] = [...found[k]].sort();
    if (Object.keys(entry).length) result[keyOf(key)] = entry;
  }
  return result;
}

export const toJsonText = (value) => `${JSON.stringify(value, null, 2)}\n`;
