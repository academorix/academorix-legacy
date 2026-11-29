// Academorix file contract:
// Purpose: plans where every file of every Encore service goes under the services layout (root = encore.service.ts, AGENTS.md, README.md, src/; src/infra, src/database, src/modules/<module>/<kind>, src/__tests__).
// Boundary: reads the tree and writes nothing; the plan is data (relative file moves per service) that services-apply.function.mjs replays; module names come from the reviewed maps copied into config/structure/services-modules.config.json, then from the file names.
// Runtime: node
// Governing contract: docs/standards/repo-layout.md (section 3), packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { relativeSpecifiers, resolveSpecifier, unitFiles } from "./move-engine.function.mjs";
import { declarationKinds } from "./services-resources.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const cliRoot = join(here, "../../..");
const CONFIG = join(cliRoot, "src/config/structure/services-modules.config.json");

export const DEFERRED_REASON =
  "generator-managed: `gen service` reads the flat layout; moves with the generator change";

/** Files that stay at the service root. */
export const ROOT_KEEP = new Set(["encore.service.ts", "AGENTS.md", "README.md"]);
/** Directories moved as they are under the module that owns them (data and fixtures read by path). */
const OPAQUE_DIRS = new Set(["evals", "seed", "contract-fixtures", "generated"]);
/** Folders that name a kind, not a module. */
const KIND_DIRS = new Set(["actions", "queries", "__tests__", "listeners", "events", "functions"]);
const CODE = /\.(?:[cm]?tsx?)$/;
const TEST = /\.(?:test|spec)\.[cm]?tsx?$/;
const SEEDER = /^(?:demo-[a-z0-9-]+|dev-seed[a-z0-9-]*|seed[a-z0-9-]*)\.ts$/;
/** Test helpers keep their names (the lint rule `no-restricted-imports` exempts them by name). */
const TEST_HELPER =
  /^(?:test-world|testing|test-fixtures|test-recordings|fake-[a-z0-9-]+|[a-z0-9-]+-testing)\.tsx?$/;
const ENTITY = /^(?:entities(?:-[a-z0-9-]+)?|field-classes)\.ts$/;
const ENDPOINT =
  /(?:^|\n)\s*(?:export\s+)?(?:const|let)\s+\w+\s*=\s*api(?:\.(?:raw|streamIn|streamOut|streamInOut))?\s*(?:<[^(]*>)?\s*\(/;
const STATEFUL =
  /\bwithTenant\b|\bwithScope\b|\bgetOrm\b|from\s+"\.\/(?:orm|db|cache)"|from\s+"encore\.dev|\bnew Topic\b|\bnew Subscription\b|\bSQLDatabase\b/;
const PREFIX_WORDS = new Set(["api", "rules", "rule", "internal", "jobs", "job"]);

const posix = (p) => p.split("\\").join("/");
export const snake = (s) => s.replace(/-/g, "_");

/** `{ key: "care/safety", dir: "services/care/safety" }` for every folder at depth two with an encore.service.ts. */
export function listServices(repo) {
  const out = [];
  const base = join(repo, "services");
  for (const domain of readdirSync(base, { withFileTypes: true })) {
    if (!domain.isDirectory() || domain.name === "node_modules" || domain.name === "lib") continue;
    for (const svc of readdirSync(join(base, domain.name), { withFileTypes: true })) {
      if (svc.isDirectory() && existsSync(join(base, domain.name, svc.name, "encore.service.ts")))
        out.push({ key: `${domain.name}/${svc.name}`, dir: `services/${domain.name}/${svc.name}` });
    }
  }
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

function loadConfig() {
  return existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, "utf8")) : {};
}

const kebabStem = (rel) =>
  basename(rel)
    .replace(/\.(?:test|spec)\.[cm]?tsx?$/, "")
    .replace(/\.[cm]?tsx?$/, "");

/** The group keys of a file stem, longest first: `api-sign-in-code` says `sign-in` then `sign`; `billing-pause` says `billing-pause` then `billing`. */
export function groupKeys(stem) {
  let parts = stem.split("-");
  if (parts.length > 1 && PREFIX_WORDS.has(parts[0])) parts = parts.slice(1);
  const keys = [];
  if (parts.length > 1) keys.push(parts.slice(0, 2).join("-"));
  keys.push(parts[0]);
  return keys;
}

/** The kind folder of a source file by its name, then its content. */
export function kindFolder(rel, text) {
  const name = kebabStem(rel);
  if (/^events?$/.test(name) || /-events?$/.test(name) || name.endsWith(".event")) return "events";
  if (ENDPOINT.test(text)) return "actions";
  if (/new\s+Subscription\s*\(/.test(text)) return "listeners";
  if (STATEFUL.test(text)) return "services";
  return "functions";
}

/**
 * Plans one service. Paths in the result are relative to the service folder.
 * @returns `{ service, core, moves: [[from, to]], modules: { name: fileCount }, notes: [] }`
 */
export function planService(repo, svc, cfg = {}) {
  const dir = join(repo, svc.dir);
  const core = snake(basename(svc.key));
  const files = unitFiles(dir);
  const notes = [];
  // `gen service` reads and writes the flat layout (service.declaration.ts, the generated files and the files the declaration names at the root);
  // those services keep it until the generator is taught the new one, then `--apply --service <key>` moves them.
  if (files.includes("service.declaration.ts"))
    return { service: svc.key, core, deferred: DEFERRED_REASON, modules: {}, moves: [], notes };
  const text = new Map();
  const read = (rel) => {
    if (!text.has(rel)) text.set(rel, readFileSync(join(dir, rel), "utf8"));
    return text.get(rel);
  };
  const dest = new Map(); // rel -> target rel
  const moduleOf = new Map(); // rel -> module (for non-test code files)
  const mapped = cfg.files ?? {};
  const cfgModules = new Set(Object.values(mapped));

  // ---- 1. fixed placements -------------------------------------------------------------------
  const pure = (rel, kind) => {
    if (!CODE.test(rel) || TEST.test(rel)) return false;
    const kinds = declarationKinds(read(rel));
    return kinds.pure === kind;
  };
  const infraTarget = new Map(); // kind -> chosen source rel
  const claim = (kind, rel, to) => {
    if (infraTarget.has(kind)) return false;
    infraTarget.set(kind, rel);
    dest.set(rel, to);
    return true;
  };
  for (const rel of files) {
    if (rel.startsWith("src/") && !rel.startsWith("src/modules/")) continue;
    const name = basename(rel);
    const root = !rel.includes("/");
    if (root && ROOT_KEEP.has(rel)) continue;
    if (rel.startsWith("migrations/")) {
      dest.set(rel, `src/database/${rel}`);
      continue;
    }
    if (root && name === "service.declaration.ts") {
      dest.set(rel, "src/service.declaration.ts");
      continue;
    }
    if (root && ENTITY.test(name)) {
      dest.set(rel, `src/database/entities/${name}`);
      continue;
    }
    if (root && name === "orm.ts") {
      dest.set(rel, "src/database/orm.ts");
      continue;
    }
    if (root && name === "db.ts" && pure(rel, "database"))
      claim("database", rel, "src/infra/database.ts");
    else if (root && name === "cache.ts" && pure(rel, "keyspace"))
      claim("keyspace", rel, "src/infra/cache.ts");
    else if (root && name === "cron.ts" && pure(rel, "cron"))
      claim("cron", rel, "src/infra/cron.ts");
    else if (root && (name === "bucket.ts" || name === "buckets.ts") && pure(rel, "bucket"))
      claim("bucket", rel, "src/infra/buckets.ts");
    else if (root && name === "secrets.ts" && pure(rel, "secret"))
      claim("secret", rel, "src/infra/secrets.ts");
    else if (/(?:^|\/)(?:events|topics)(?:\.event)?\.ts$/.test(rel) && pure(rel, "topic"))
      claim("topic", rel, "src/infra/topics.ts");
  }

  // ---- 2. directories moved whole, seeders, test helpers --------------------------------------
  const topDir = (rel) => (rel.includes("/") ? rel.split("/")[0] : "");
  const dirModule = (d) => (cfgModules.has(snake(d)) ? snake(d) : snake(d));
  for (const rel of files) {
    if (dest.has(rel) || rel.startsWith("src/") || ROOT_KEEP.has(rel)) continue;
    const top = topDir(rel);
    if (top && OPAQUE_DIRS.has(top)) {
      const owner = top === "seed" ? "seeders" : null;
      if (owner) dest.set(rel, `src/database/seeders/${rel.slice(top.length + 1)}`);
      else dest.set(rel, `src/modules/${mapped[`${top}/`] ?? core}/${rel}`);
    }
  }
  const rootSeeder = (rel) => !rel.includes("/") && SEEDER.test(rel);
  const rootHelper = (rel) => !rel.includes("/") && TEST_HELPER.test(rel) && !TEST.test(rel);

  // ---- 3. modules of the source files ---------------------------------------------------------
  const sources = files.filter(
    (rel) =>
      !dest.has(rel) &&
      !rel.startsWith("src/") &&
      !ROOT_KEEP.has(rel) &&
      !TEST.test(rel) &&
      !rel.includes("__tests__/") &&
      !rel.includes("__snapshots__/"),
  );
  // group counts over the root source files that no reviewed map names
  const counts = new Map();
  const stemsMapped = [];
  for (const rel of sources) {
    if (rel.includes("/") || !CODE.test(rel) || rootSeeder(rel) || rootHelper(rel)) continue;
    if (mapped[rel]) stemsMapped.push({ stem: kebabStem(rel), module: mapped[rel] });
    else
      for (const k of new Set(groupKeys(kebabStem(rel)))) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const groupModules = new Set(
    [...counts].filter(([w, n]) => n >= 3 && w.length >= 3).map(([w]) => w),
  );
  const moduleFor = (rel) => {
    if (mapped[rel]) return mapped[rel];
    const top = topDir(rel);
    if (top && !KIND_DIRS.has(top)) return dirModule(top);
    const stem = kebabStem(rel);
    // a file next to mapped siblings: the longest shared stem prefix decides
    let best = null;
    for (const m of stemsMapped) {
      if (stem === m.stem || stem.startsWith(`${m.stem}-`) || m.stem.startsWith(`${stem}-`)) {
        if (!best || m.stem.length > best.stem.length) best = m;
      }
    }
    if (best) return best.module;
    for (const k of groupKeys(stem)) if (groupModules.has(k)) return snake(k);
    return core;
  };
  const used = new Map(); // target -> source (collision check)
  const place = (rel, to) => {
    let target = to;
    if (used.has(target)) {
      // keep the folder in the name when two files meet
      const parts = rel.split("/");
      target = to.replace(/\/([^/]+)$/, `/${parts.slice(0, -1).join("-") || "dup"}-$1`);
      if (used.has(target)) throw new Error(`${svc.key}: two files meet at ${target}: ${rel}`);
      notes.push(`renamed on collision: ${rel} -> ${target}`);
    }
    used.set(target, rel);
    dest.set(rel, target);
  };
  for (const rel of files) if (dest.has(rel)) used.set(dest.get(rel), rel);
  for (const rel of sources) {
    if (rootSeeder(rel)) {
      place(rel, `src/database/seeders/${basename(rel)}`);
      continue;
    }
    if (rootHelper(rel)) {
      place(rel, `src/__tests__/${basename(rel)}`);
      continue;
    }
    if (!CODE.test(rel)) {
      const m = moduleFor(rel);
      moduleOf.set(rel, m);
      place(rel, `src/modules/${m}/assets/${basename(rel)}`);
      continue;
    }
    const m = moduleFor(rel);
    moduleOf.set(rel, m);
    const kind = kindFolder(rel, read(rel));
    place(rel, `src/modules/${m}/${kind}/${basename(rel)}`);
  }
  // modules of files already under src/modules
  for (const rel of files) {
    const m = /^src\/modules\/([^/]+)\//.exec(rel)?.[1];
    if (m) moduleOf.set(rel, m);
  }

  // ---- 4. tests --------------------------------------------------------------------------------
  const finalOf = (rel) => dest.get(rel) ?? rel;
  const subjectModule = (rel) => {
    const stem = kebabStem(rel);
    // the file of the same name next to it (or one level up when in __tests__)
    const candidates = [
      rel.replace(/\.(?:test|spec)(\.[cm]?tsx?)$/, "$1"),
      rel.replace(/__tests__\//, "").replace(/\.(?:test|spec)(\.[cm]?tsx?)$/, "$1"),
    ];
    for (const c of candidates) if (moduleOf.has(c) && c !== rel) return moduleOf.get(c);
    // else the modules of the files it imports
    const seen = new Set();
    for (const s of relativeSpecifiers(read(rel))) {
      const hit = resolveSpecifier(join(dir, rel), s.spec);
      if (!hit || !hit.startsWith(`${dir}/`)) continue;
      const r = posix(hit.slice(dir.length + 1));
      const m = moduleOf.get(r);
      if (m) seen.add(m);
    }
    void stem;
    return seen.size === 1 ? [...seen][0] : null;
  };
  for (const rel of files) {
    if (dest.has(rel) || ROOT_KEEP.has(rel) || rel.startsWith("src/")) continue;
    const isTest = TEST.test(rel);
    const inTestsDir = rel.includes("__tests__/");
    if (rel.includes("__snapshots__/")) {
      place(rel, `src/__tests__/${rel.split("/").slice(-2).join("/")}`);
      continue;
    }
    if (!isTest && !inTestsDir) continue;
    const top = topDir(rel);
    let m = null;
    if (top && !KIND_DIRS.has(top) && !OPAQUE_DIRS.has(top)) m = dirModule(top);
    else m = subjectModule(rel);
    const base = basename(rel);
    if (!CODE.test(rel)) place(rel, `src/__tests__/${base}`);
    else if (m) place(rel, `src/modules/${m}/__tests__/${base}`);
    else place(rel, `src/__tests__/${base}`);
  }
  void finalOf;

  // anything left at the root that is not decided is reported, never guessed
  for (const rel of files) {
    if (!dest.has(rel) && !rel.startsWith("src/") && !ROOT_KEEP.has(rel))
      notes.push(`undecided, stays: ${rel}`);
  }
  const moves = [...dest].filter(([a, b]) => a !== b).sort((a, b) => a[0].localeCompare(b[0]));
  const modules = {};
  for (const [, to] of moves) {
    const m = /^src\/modules\/([^/]+)\//.exec(to)?.[1];
    if (m) modules[m] = (modules[m] ?? 0) + 1;
  }
  return { service: svc.key, core, modules, moves, notes };
}

/** The plan for every service in the tree. */
export function buildServicesPlan(repo) {
  const cfg = loadConfig();
  const services = listServices(repo).map((svc) => planService(repo, svc, cfg[svc.key]));
  const total = (f) => services.reduce((n, s) => n + f(s), 0);
  return {
    area: "services",
    version: 1,
    summary: {
      services: services.length,
      moves: total((s) => s.moves.length),
      undecided: total((s) => s.notes.filter((n) => n.startsWith("undecided")).length),
      deferred: services.filter((s) => s.deferred).map((s) => s.service),
    },
    services,
  };
}

void createRequire;
