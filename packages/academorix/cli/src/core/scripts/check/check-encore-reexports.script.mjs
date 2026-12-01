#!/usr/bin/env node
// Academorix file contract:
// Purpose: `academorix check encore-reexports`: fails on any re-export of an Encore infrastructure resource
//          (Bucket, Topic, SQLDatabase, CacheCluster or keyspace, secret) from a file other than the one declaring it.
// Boundary: reads services/**/*.ts; writes nothing.
// Runtime: node
// Governing contract: services/AGENTS.md (Encore resources); ACA-2958 C1
//
// Why (ACA-2958 C1): Encore ties a resource to the services that use it by parsing each import of the
// declaration. `export { careFiles } from "../../../infra/buckets"` in files' bucket.service.ts hid the
// bucket from that parse, so at run time the files service got a no-op bucket ("noop bucket does not
// support upload / exists / list …") and every upload, download and staff photo failed. Import a
// resource straight from the file that declares it (`src/infra/<kind>.ts`), never through a re-export.
//
// A re-export is `export { a } from "…"`, `export * from "…"`, or `export { a }` of a name imported from
// a resource file. The chain is followed: a re-export of a re-export is caught too. `export type` is fine.
//
//   node packages/academorix/cli/bin/academorix.mjs check encore-reexports [--root <repo root>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Encore resource constructors, by the `encore.dev` module that exports them. */
export const RESOURCE_MODULES = {
  "encore.dev/storage/objects": ["Bucket"],
  "encore.dev/pubsub": ["Topic"],
  "encore.dev/storage/sqldb": ["SQLDatabase"],
  "encore.dev/storage/cache": [
    "CacheCluster",
    "StringKeyspace",
    "IntKeyspace",
    "FloatKeyspace",
    "StructKeyspace",
    "ListKeyspace",
    "SetKeyspace",
  ],
  "encore.dev/config": ["secret"],
};

/**
 * Re-exports that stay, each with its reason. Keyed by repo-relative path (glob `*` = one path segment).
 * A new line needs review; never add one to silence a bucket, topic, cache or secret.
 *
 * - `services/<area>/<service>/src/infra/database.ts`: Encore reads a database's migrations path as a
 *   folder at or below the declaring file, so the layout declares each `db` in `src/database/database.ts`
 *   beside its migrations and `src/infra/database.ts` re-exports it (one hop, nothing else). Every DB-backed
 *   suite runs through it (Lukas's 6490fa23d5 run: no database error in any service). Whether a cloud
 *   deploy still ties each database to its service is open (ACA-2958 wf1 finding); a second hop (settings'
 *   former `db.service.ts`) is not allowed.
 */
export const ALLOWED = ["services/*/*/src/infra/database.ts"];

const SKIP_DIRS = new Set(["node_modules", ".encore", "encore.gen", "dist", "build"]);
const EXT = [".ts", ".tsx", ".mts", "/index.ts", "/index.tsx"];

const stripComments = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

const lineOf = (src, index) => src.slice(0, index).split("\n").length;

/** `a`, `a as b`, `type a` → [{ from: "a", to: "b", type }] */
function names(list) {
  return list
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean)
    .map((n) => {
      const type = /^type\s/.test(n);
      const [from, to] = n.replace(/^type\s+/, "").split(/\s+as\s+/);
      return { from: from.trim(), to: (to ?? from).trim(), type };
    });
}

/** Parses one file: its declared resources, imports, and re-exports. */
export function parseSource(source) {
  const src = stripComments(source);
  // Local names bound to an Encore resource constructor (handles `import { Bucket as B }`).
  const ctors = new Map();
  const imports = new Map(); // local name -> { spec, name }
  for (const m of src.matchAll(
    /(^|\n)\s*import\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g,
  )) {
    if (m[2]) continue;
    for (const n of names(m[3])) {
      if (n.type) continue;
      if ((RESOURCE_MODULES[m[4]] ?? []).includes(n.from)) ctors.set(n.to, n.from);
      else imports.set(n.to, { spec: m[4], name: n.from });
    }
  }
  const declared = new Map(); // exported name -> { kind, line }
  if (ctors.size) {
    const alt = [...ctors.keys()].map((k) => k.replace(/[$]/g, "\\$")).join("|");
    const re = new RegExp(
      `(^|\\n)\\s*export\\s+const\\s+([A-Za-z_$][\\w$]*)\\s*(?::[^=]+)?=\\s*(?:new\\s+(${alt})\\b|(${alt})(?:\\.named)?\\s*[<(])`,
      "g",
    );
    for (const m of src.matchAll(re))
      declared.set(m[2], {
        kind: ctors.get(m[3] ?? m[4]),
        line: lineOf(src, m.index + m[0].search(/\S/)),
      });
  }
  const reexports = []; // { spec | null, names: [{from,to}] | "*", line }
  for (const m of src.matchAll(
    /(^|\n)\s*export\s+(type\s+)?\{([^}]*)\}\s*(?:from\s*["']([^"']+)["'])?/g,
  )) {
    if (m[2]) continue;
    const list = names(m[3]).filter((n) => !n.type);
    if (list.length)
      reexports.push({
        spec: m[4] ?? null,
        names: list,
        line: lineOf(src, m.index + m[0].search(/\S/)),
      });
  }
  for (const m of src.matchAll(
    /(^|\n)\s*export\s+\*\s*(?:as\s+[\w$]+\s*)?from\s*["']([^"']+)["']/g,
  ))
    reexports.push({ spec: m[2], names: "*", line: lineOf(src, m.index + m[0].search(/\S/)) });
  return { declared, imports, reexports };
}

function resolveSpec(fromFile, spec) {
  if (!spec.startsWith(".")) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const c of [base, ...EXT.map((e) => base + e)])
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(path.join(dir, e.name));
    } else if (/\.(m?ts|tsx)$/.test(e.name) && !e.name.endsWith(".d.ts")) {
      yield path.join(dir, e.name);
    }
  }
}

const globRe = (g) =>
  new RegExp(`^${g.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+")}$`);

/**
 * Every re-export of an Encore resource under `<root>/services`: [{ file, line, name, kind, declaredIn }].
 * `allowed` is a list of repo-relative globs whose re-exports are accepted (default {@link ALLOWED}).
 */
export function scan(root, { allowed = ALLOWED } = {}) {
  const parsed = new Map();
  const parse = (f) => {
    if (!parsed.has(f)) parsed.set(f, parseSource(fs.readFileSync(f, "utf8")));
    return parsed.get(f);
  };
  // The resource a name exported by `file` stands for (following re-export chains), or null.
  const resourceOf = (file, name, seen = new Set()) => {
    const key = `${file}#${name}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const p = parse(file);
    const own = p.declared.get(name);
    if (own) return { ...own, declaredIn: file };
    for (const r of p.reexports) {
      if (r.names === "*") {
        const t = resolveSpec(file, r.spec);
        const hit = t && resourceOf(t, name, seen);
        if (hit) return hit;
        continue;
      }
      const n = r.names.find((x) => x.to === name);
      if (!n) continue;
      if (r.spec) {
        const t = resolveSpec(file, r.spec);
        return t ? resourceOf(t, n.from, seen) : null;
      }
      const imp = p.imports.get(n.from);
      const t = imp && resolveSpec(file, imp.spec);
      return t ? resourceOf(t, imp.name, seen) : null;
    }
    return null;
  };
  const allow = allowed.map(globRe);
  const out = [];
  const servicesDir = path.join(root, "services");
  for (const file of walk(servicesDir)) {
    const rel = path.relative(root, file);
    const p = parse(file);
    for (const r of p.reexports) {
      const hits = [];
      if (r.names === "*") {
        const t = resolveSpec(file, r.spec);
        if (t) {
          const tp = parse(t);
          const exported = [
            ...tp.declared.keys(),
            ...tp.reexports.flatMap((tr) => (tr.names === "*" ? [] : tr.names.map((n) => n.to))),
          ];
          for (const name of new Set(exported)) {
            const res = resourceOf(t, name);
            if (res) hits.push({ name, ...res });
          }
        }
      } else {
        for (const n of r.names) {
          let res = null;
          if (r.spec) {
            const t = resolveSpec(file, r.spec);
            res = t && resourceOf(t, n.from);
          } else {
            const imp = p.imports.get(n.from);
            const t = imp && resolveSpec(file, imp.spec);
            res = t && resourceOf(t, imp.name);
          }
          if (res) hits.push({ name: n.to, ...res });
        }
      }
      if (!hits.length || allow.some((re) => re.test(rel))) continue;
      for (const h of hits)
        out.push({
          file: rel,
          line: r.line,
          name: h.name,
          kind: h.kind,
          declaredIn: path.relative(root, h.declaredIn),
        });
    }
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--root");
  const root =
    i >= 0
      ? path.resolve(process.argv[i + 1])
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const bad = scan(root);
  if (bad.length) {
    console.error(
      "check-encore-reexports: an Encore resource must be imported from the file that declares it, never re-exported (ACA-2958 C1):",
    );
    for (const b of bad)
      console.error(
        `  ${b.file}:${b.line} re-exports ${b.kind} "${b.name}" — import it from ${b.declaredIn} instead`,
      );
    process.exit(1);
  }
  console.log("check-encore-reexports: no Encore resource is re-exported");
}
