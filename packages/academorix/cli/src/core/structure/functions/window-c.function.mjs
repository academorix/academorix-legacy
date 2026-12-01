// Academorix file contract:
// Purpose: plans and applies Window C (ACA-2975): the old -> new map generated from the tree (services by product and area, apps and packages by product, shared code in packages/shared, workers by product), then git mv, path and specifier rewrites, package and Encore service renames, workspace globs, one `#*` import per member with its climbing-import codemod and a report-only lint rule.
// Boundary: reads git's file list and the files it names; apply() writes only tracked text files, package.json, pnpm-workspace.yaml and .oxlintrc.jsonc, moves with `git mv` only, and fails when an Encore resource name (database, topic, subscription, cron, keyspace, bucket, secret) would change. Every phase is idempotent.
// Runtime: node
// Governing contract: the Window C ADR (FINAL GROUPING), packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import {
  GATE,
  HASH_IMPORT,
  LINT_MARKER,
  LINT_RULE,
  MEMBER_RULES,
  NO_REWRITE,
  NO_REWRITE_NAMES,
  PILOT,
  PRODUCTS,
  PRODUCT_PREFIXES,
  REGISTRY,
  SERVICE_KIT,
  SERVICE_RULES,
  WORKER_RULES,
  WORKSPACE_GLOBS,
} from "#config/structure/window-c.config.mjs";

export const AREA = "window-c-map";

const BINARY =
  /\.(?:png|jpe?g|gif|webp|avif|ico|icns|svgz?|pdf|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|ogg|zip|gz|tgz|glb|gltf|bin|wasm|lockb|keystore|jks|p12|der|onnx|pt|parquet)$/i;
const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const RESOLVE_EXT = [".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs", ".js", ".jsx", ".json"];

/** Runs git in the repository and returns its output. */
function git(repo, args) {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 });
}

/** The tracked files of the repository (git's index), repo-relative. */
export function trackedFiles(repo) {
  return git(repo, ["ls-files", "-z"]).split("\0").filter(Boolean);
}

/** The tracked files and every folder that holds one. */
export function indexOf(files) {
  const dirs = new Set([""]);
  for (const f of files) {
    for (let i = f.lastIndexOf("/"); i > 0; i = f.lastIndexOf("/", i - 1)) {
      const d = f.slice(0, i);
      if (dirs.has(d)) break;
      dirs.add(d);
    }
  }
  return { files: new Set(files), dirs };
}

const read = (repo, rel) => readFileSync(join(repo, rel), "utf8");
const exists = (repo, rel) => existsSync(join(repo, rel));
/** Whether a path is a regular file (a symlink, even to a file, is not: its text is git's link path). */
const isRegular = (repo, rel) => {
  try {
    return lstatSync(join(repo, rel)).isFile();
  } catch {
    return false;
  }
};
const sortBy = (key) => (a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** The client identifier Encore generates for a service name (`person-registry` -> `person_registry`). */
export const clientIdent = (name) => name.replace(/-/g, "_");

/** The rule of an Encore service, found by its old or its new name: `{ dir, name }` or null. */
export function serviceRule(name) {
  const direct = SERVICE_RULES[name];
  if (direct) return { dir: `services/${direct[0]}`, name: direct[1] ?? name, key: name };
  for (const [key, [dir, renamed]] of Object.entries(SERVICE_RULES))
    if (renamed === name) return { dir: `services/${dir}`, name, key };
  return null;
}

/** The rule of a workspace member, found by its old or its new package name. */
export function memberRule(name) {
  if (MEMBER_RULES[name]) return { ...MEMBER_RULES[name], key: name };
  for (const [key, rule] of Object.entries(MEMBER_RULES))
    if (rule.name === name) return { ...rule, key };
  return null;
}

/** The Encore services of a tree: `[{ dir, name }]` from every encore.service.ts. */
export function listServices(repo, files) {
  const out = [];
  for (const f of files) {
    if (!f.startsWith("services/") || !f.endsWith("/encore.service.ts")) continue;
    const m = /new\s+Service\(\s*(["'])([^"']+)\1/.exec(read(repo, f));
    if (m) out.push({ dir: posix.dirname(f), name: m[2] });
  }
  return out.sort(sortBy("dir"));
}

/** The `packages:` globs of pnpm-workspace.yaml. */
export function workspaceGlobs(repo) {
  if (!exists(repo, "pnpm-workspace.yaml")) return [];
  const globs = [];
  let inside = false;
  for (const line of read(repo, "pnpm-workspace.yaml").split("\n")) {
    if (/^packages:\s*$/.test(line)) inside = true;
    else if (inside && /^\S/.test(line)) break;
    else if (inside) {
      const m = /^\s*-\s*["']?([^"'#\s]+)["']?/.exec(line);
      if (m) globs.push(m[1]);
    }
  }
  return globs;
}

const globMatch = (glob, dir) => {
  const g = glob.split("/");
  const d = dir.split("/");
  return g.length === d.length && g.every((s, i) => s === "*" || s === d[i]);
};

/** The workspace members of a tree: `[{ dir, name, pkg }]` (a package.json in a folder the workspace globs name). */
export function listMembers(repo, files) {
  const globs = workspaceGlobs(repo);
  const out = [];
  for (const f of files) {
    if (!f.endsWith("package.json") || posix.basename(f) !== "package.json") continue;
    const dir = posix.dirname(f);
    if (!globs.some((g) => globMatch(g, dir))) continue;
    let pkg;
    try {
      pkg = JSON.parse(read(repo, f));
    } catch {
      continue;
    }
    if (pkg.name) out.push({ dir, name: pkg.name, pkg });
  }
  return out.sort(sortBy("dir"));
}

/** The worker folders of a tree (workers/<group>/<name>). */
export function listWorkers(idx) {
  return [...idx.dirs].filter((d) => /^workers\/[^/]+\/[^/]+$/.test(d)).sort();
}

const RESOURCE_PATTERNS = [
  ["database", /new\s+SQLDatabase\s*\(\s*(?:(["'`])([^"'`]*)\1|([^,)]+))/g],
  ["topic", /new\s+Topic\s*(?:<[^()]*?>)?\s*\(\s*(?:(["'`])([^"'`]*)\1|([^,)]+))/g],
  [
    "subscription",
    /new\s+Subscription\s*(?:<[^()]*?>)?\s*\(\s*[^,]+,\s*(?:(["'`])([^"'`]*)\1|([^,)]+))/g,
  ],
  ["cron", /new\s+CronJob\s*\(\s*(?:(["'`])([^"'`]*)\1|([^,)]+))/g],
  ["bucket", /new\s+Bucket\s*\(\s*(?:(["'`])([^"'`]*)\1|([^,)]+))/g],
  [
    "keyspace",
    /new\s+\w*Keyspace\s*(?:<[^()]*?>)?\s*\(\s*[^,]+,\s*\{[^}]*?keyPattern\s*:\s*(?:(["'`])([^"'`]*)\1|([^,}]+))/g,
  ],
  ["secret", /(?<![\w$.])secret\s*\(\s*(?:(["'`])([^"'`]*)\1|([^,)]+))/g],
];

/** A source text without its comments (so a word like `secret(` in prose is not read as a resource); strings are kept. */
export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

/**
 * The Encore resource names of the services folder, keyed by each service's final Encore name (so a tree before and after
 * the move compares byte for byte); the shared kit is `service-kit`, any other code under services/ is `services-other`.
 * A name that is not a string literal is recorded as `<expr>` plus its text.
 */
export function resourceInventory(repo, files, finalName) {
  const services = listServices(repo, files);
  const kitDirs = [SERVICE_KIT.from, SERVICE_KIT.to];
  const owner = (f) => {
    for (const k of kitDirs) if (f.startsWith(`${k}/`)) return "service-kit";
    let best = null;
    for (const s of services)
      if (f.startsWith(`${s.dir}/`) && (!best || s.dir.length > best.dir.length)) best = s;
    if (best) return finalName(best.name);
    return f.startsWith("services/") ? "services-other" : null;
  };
  const out = {};
  for (const f of files) {
    if (!/\.(?:ts|tsx|mts)$/.test(f) || /\.(?:test|spec)\.tsx?$/.test(f) || f.endsWith(".d.ts"))
      continue;
    if (/(?:^|\/)__tests__\//.test(f)) continue;
    const key = owner(f);
    if (!key || !isRegular(repo, f)) continue;
    const raw = read(repo, f);
    if (!/SQLDatabase|Topic|Subscription|CronJob|Keyspace|Bucket|secret/.test(raw)) continue;
    const text = stripComments(raw);
    for (const [kind, re] of RESOURCE_PATTERNS) {
      for (const m of text.matchAll(re)) {
        const name = m[2] !== undefined ? m[2] : `<expr>${m[3].trim()}`;
        ((out[key] ??= {})[kind] ??= new Set()).add(name);
      }
    }
  }
  return Object.fromEntries(
    Object.keys(out)
      .sort()
      .map((k) => [
        k,
        Object.fromEntries(
          Object.keys(out[k])
            .sort()
            .map((kind) => [kind, [...out[k][kind]].sort()]),
        ),
      ]),
  );
}

/** The product a final path belongs to, or null (root files, tooling). */
export function productOf(path) {
  for (const [prefix, product] of PRODUCT_PREFIXES)
    if (path.startsWith(prefix) || `${path}/` === prefix) return product;
  return null;
}

/** Maps a path through unit moves (`[{ from, to }]`, longest first); a path outside every unit is returned unchanged. */
export function makeMapper(units) {
  const sorted = [...units].sort((a, b) => b.from.length - a.from.length);
  return (p) => {
    for (const u of sorted)
      if (p === u.from || p.startsWith(`${u.from}/`)) return u.to + p.slice(u.from.length);
    return p;
  };
}

/**
 * The plan of a tree: unit moves, Encore and package renames, held (gated) steps, members that leave, the resource snapshot.
 * With a committed plan, records it holds that are already applied are kept, so the plan of an applied tree equals the committed one.
 */
export function buildWindowCPlan(repo, committed = null) {
  const files = trackedFiles(repo);
  const idx = indexOf(files);
  const units = [];
  const encoreRenames = [];
  const packageRenames = [];
  const unplaced = [];
  const conflicts = [];
  const leaves = [];
  const stays = [];
  const gated = [];

  const services = listServices(repo, files);
  for (const s of services) {
    const rule = serviceRule(s.name);
    if (!rule) {
      unplaced.push(`${s.dir} (Encore service "${s.name}")`);
      continue;
    }
    if (posix.basename(rule.dir) !== rule.name)
      conflicts.push(`${rule.dir}: Encore name "${rule.name}" is not its folder name`);
    if (rule.dir !== s.dir) units.push({ kind: "service", from: s.dir, to: rule.dir });
    if (rule.name !== s.name)
      encoreRenames.push({
        from: s.name,
        to: rule.name,
        clientFrom: clientIdent(s.name),
        clientTo: clientIdent(rule.name),
        dir: rule.dir,
      });
  }
  if (idx.dirs.has(SERVICE_KIT.from))
    gated.push({ kind: "package", from: SERVICE_KIT.from, to: SERVICE_KIT.to, gate: GATE });

  for (const m of listMembers(repo, files)) {
    const rule = memberRule(m.name);
    if (!rule) {
      stays.push(m.dir);
      continue;
    }
    if (rule.leaves) {
      leaves.push({ from: m.dir, name: m.name, to: rule.leaves });
      continue;
    }
    if (rule.to && rule.to !== m.dir)
      units.push({ kind: m.dir.startsWith("apps/") ? "app" : "package", from: m.dir, to: rule.to });
    if (rule.name && rule.name !== m.name) packageRenames.push({ from: m.name, to: rule.name });
  }
  for (const w of listWorkers(idx)) {
    const to = WORKER_RULES[posix.basename(w)];
    if (!to) stays.push(w);
    else if (to !== w) units.push({ kind: "worker", from: w, to });
  }

  // merge the committed records that are already applied
  if (committed) {
    const haveUnit = new Set(units.map((u) => u.from));
    for (const u of committed.units ?? [])
      if (!haveUnit.has(u.from) && !idx.dirs.has(u.from) && idx.dirs.has(u.to)) units.push(u);
    const names = new Set(services.map((s) => s.name));
    const haveEncore = new Set(encoreRenames.map((r) => r.from));
    for (const r of committed.encoreRenames ?? [])
      if (!haveEncore.has(r.from) && names.has(r.to) && !names.has(r.from)) encoreRenames.push(r);
    const pkgNames = new Set(listMembers(repo, files).map((m) => m.name));
    const havePkg = new Set(packageRenames.map((r) => r.from));
    for (const r of committed.packageRenames ?? [])
      if (!havePkg.has(r.from) && pkgNames.has(r.to) && !pkgNames.has(r.from))
        packageRenames.push(r);
    const haveGated = new Set(gated.map((g) => g.from));
    for (const g of committed.gated ?? [])
      if (!haveGated.has(g.from) && !idx.dirs.has(g.from) && idx.dirs.has(g.to)) gated.push(g);
  }
  units.sort(sortBy("from"));
  encoreRenames.sort(sortBy("from"));
  packageRenames.sort(sortBy("from"));
  gated.sort(sortBy("from"));

  // every target is unique, and no target is a path that stays
  const targets = new Map();
  for (const u of [...units, ...gated]) {
    if (targets.has(u.to))
      conflicts.push(`${u.from} and ${targets.get(u.to)} both move to ${u.to}`);
    targets.set(u.to, u.from);
    const movingAway = units.some((o) => o.from === u.to);
    if (u.from !== u.to && idx.dirs.has(u.to) && idx.dirs.has(u.from) && !movingAway)
      conflicts.push(`${u.from} moves to ${u.to}, which exists`);
  }
  const finalNames = new Map();
  for (const s of services) {
    const n = serviceRule(s.name)?.name ?? s.name;
    if (finalNames.has(n))
      conflicts.push(`Encore name "${n}" twice: ${finalNames.get(n)} and ${s.dir}`);
    finalNames.set(n, s.dir);
  }

  const finalName = (n) => serviceRule(n)?.name ?? n;
  const resources = resourceInventory(repo, files, finalName);
  const renamedTo = new Set(encoreRenames.map((r) => r.to));
  const subscriptions = [];
  for (const [svc, kinds] of Object.entries(resources))
    if (renamedTo.has(svc))
      for (const name of kinds.subscription ?? [])
        subscriptions.push({
          service: svc,
          subscription: name,
          forced: false,
          handling:
            "the subscription name stays byte-identical, so Encore keeps the same subscription and its in-flight messages; only its owning service is renamed",
        });

  const count = (kind) => units.filter((u) => u.kind === kind).length;
  return {
    area: AREA,
    version: 1,
    summary: {
      apps: count("app"),
      packages: count("package"),
      services: count("service"),
      workers: count("worker"),
      encoreRenames: encoreRenames.length,
      packageRenames: packageRenames.length,
      gated: gated.length,
      leaves: leaves.length,
      unplaced: unplaced.length,
      conflicts: conflicts.length,
    },
    units,
    encoreRenames,
    packageRenames,
    gated,
    leaves,
    stays: stays.sort(),
    unplaced,
    conflicts,
    workspaceGlobs: WORKSPACE_GLOBS,
    registry: REGISTRY,
    hashImport: HASH_IMPORT,
    pilot: PILOT,
    resources,
    subscriptions,
  };
}

// ---------------------------------------------------------------- path rewrites

const REL_TOKEN = /(?<![\w@$./-])(\.\.?\/[^\s"'`()<>[\]{},;|\\*?#!]*)/g;
const ROOT_TOKEN =
  /(?<![\w@$./-])((?:apps|packages|services|workers)\/[A-Za-z0-9_.@()[\]-]+(?:\/[A-Za-z0-9_.@()[\]-]+)*)/g;
const BARE_TOKEN = /(?<![\w@$./-])([a-z][a-z0-9-]*\/[a-z][a-z0-9_-]*(?:\/[A-Za-z0-9_.@()[\]-]+)*)/g;

/** Splits trailing sentence punctuation off a path token (a `..` at the end is part of the path). */
function splitTail(token) {
  let end = token.length;
  while (end > 0 && /[,;:)]/.test(token[end - 1])) end--;
  if (end > 1 && token[end - 1] === "." && !/[./]/.test(token[end - 2])) end--;
  return [token.slice(0, end), token.slice(end)];
}

/** The tracked path a base path names: itself, with a code extension, or its folder index; else null. */
export function resolveTracked(idx, base) {
  if (idx.files.has(base) || idx.dirs.has(base)) return base;
  for (const e of RESOLVE_EXT) if (idx.files.has(base + e)) return base;
  for (const e of RESOLVE_EXT) if (idx.files.has(`${base}/index${e}`)) return base;
  return null;
}

/** Whether a file is never rewritten by a path pass. */
export function isProtected(f) {
  return NO_REWRITE.some((p) => f.startsWith(p)) || NO_REWRITE_NAMES.test(f) || BINARY.test(f);
}

/**
 * Rewrites the paths of one text that a set of moves changes: relative paths (resolved from the file's old place, written from its
 * new one), repo-root paths (`apps/…`, `packages/…`, `services/…`, `workers/…`) and, in the services' own config, paths written
 * relative to services/. Returns the new text.
 */
export function rewritePaths(f, text, { idx, map }) {
  const to = map(f);
  const dir = posix.dirname(f);
  const toDir = posix.dirname(to);
  let next = text.replace(REL_TOKEN, (all, token) => {
    const [path, tail] = splitTail(token);
    const clean = path.replace(/\/+$/, "");
    const base = posix.normalize(posix.join(dir, clean));
    if (base.startsWith("..") || base === ".") return all;
    const hit = resolveTracked(idx, base);
    if (hit === null) return all;
    const target = map(base);
    if (target === base && to === f) return all;
    let rel = posix.relative(toDir, target) || ".";
    if (!rel.startsWith(".")) rel = `./${rel}`;
    if (path.endsWith("/") && !rel.endsWith("/")) rel += "/";
    return rel === path ? all : rel + tail;
  });
  if (/(?:apps|packages|services|workers)\//.test(next))
    next = next.replace(ROOT_TOKEN, (all, token) => {
      const [path, tail] = splitTail(token);
      const mapped = map(path);
      return mapped === path ? all : mapped + tail;
    });
  const bareScope =
    (f.startsWith("services/") && !CODE.test(f)) || f.startsWith("services/scripts/");
  if (bareScope)
    next = next.replace(BARE_TOKEN, (all, token) => {
      const [path, tail] = splitTail(token);
      const full = `services/${path}`;
      const mapped = map(full);
      if (mapped === full || !mapped.startsWith("services/")) return all;
      return mapped.slice("services/".length) + tail;
    });
  return next;
}

/** The unit moves still to make (source on disk, target not); gated moves only with `includeGated`. */
export function pendingUnits(repo, plan, { includeGated = false } = {}) {
  const list = [...plan.units, ...(includeGated ? plan.gated : [])];
  return list.filter((u) => exists(repo, u.from) && !exists(repo, u.to));
}

/** Text files a path pass may edit: tracked regular files (never a symlink), not protected, not larger than 2 MB. */
function editableText(repo, files) {
  return files.filter((f) => {
    if (isProtected(f)) return false;
    try {
      const info = lstatSync(join(repo, f));
      return info.isFile() && info.size <= 2_000_000;
    } catch {
      return false;
    }
  });
}

/** The Encore resource names one text declares, as sorted `kind "name"` lines. */
export function resourceNames(raw) {
  if (!/SQLDatabase|Topic|Subscription|CronJob|Keyspace|Bucket|secret/.test(raw)) return [];
  const text = stripComments(raw);
  const out = [];
  for (const [kind, re] of RESOURCE_PATTERNS)
    for (const m of text.matchAll(re))
      out.push(`${kind} "${m[2] !== undefined ? m[2] : `<expr>${m[3].trim()}`}"`);
  return out.sort();
}

/** Refuses a batch of edits (`Map(file -> new text)`) that would change a resource name, before anything is written. */
export function refuseResourceEdits(repo, edits) {
  const lines = [];
  for (const [f, next] of edits) {
    if (!f.startsWith("services/") || !/\.(?:ts|tsx|mts)$/.test(f)) continue;
    const before = resourceNames(read(repo, f));
    const after = resourceNames(next);
    const a = new Set(after);
    const b = new Set(before);
    for (const n of before) if (!a.has(n)) lines.push(`${f} ${n} disappears`);
    for (const n of after) if (!b.has(n)) lines.push(`${f} ${n} appears`);
  }
  if (lines.length)
    throw new Error(
      `Window C: an Encore resource name would change (a renamed resource is a new, empty one); nothing was written:\n${lines.join("\n")}`,
    );
}

/** Phase `units`: every path that names a moving unit is rewritten (from the old tree), then the units move with git mv. */
export function applyUnits(repo, plan, { includeGated = false } = {}) {
  const pending = pendingUnits(repo, plan, { includeGated });
  if (!pending.length) return null;
  const files = trackedFiles(repo);
  const idx = indexOf(files);
  const map = makeMapper(pending);
  const edits = new Map();
  for (const f of editableText(repo, files)) {
    const text = read(repo, f);
    const next = rewritePaths(f, text, { idx, map });
    if (next !== text) edits.set(f, next);
  }
  refuseResourceEdits(repo, edits);
  for (const u of pending) {
    mkdirSync(join(repo, posix.dirname(u.to)), { recursive: true });
    git(repo, ["mv", u.from, u.to]);
  }
  for (const [f, text] of edits) writeFileSync(join(repo, map(f)), text);
  return { moved: pending.length, rewritten: [...edits.keys()].map(map).sort() };
}

/** Phase `packages`: every old package name (as a whole name or a subpath) becomes its new one. */
export function applyPackageRenames(repo, plan) {
  if (!plan.packageRenames.length) return [];
  const res = plan.packageRenames.map((r) => [
    new RegExp(`(?<![\\w@./-])${escapeRe(r.from)}(?![\\w-])`, "g"),
    r.to,
  ]);
  const edits = new Map();
  for (const f of editableText(repo, trackedFiles(repo))) {
    const text = read(repo, f);
    if (!plan.packageRenames.some((r) => text.includes(r.from))) continue;
    let next = text;
    for (const [re, to] of res) next = next.replace(re, to);
    if (next !== text) edits.set(f, next);
  }
  refuseResourceEdits(repo, edits);
  for (const [f, text] of edits) writeFileSync(join(repo, f), text);
  return [...edits.keys()];
}

const CLIENT_IMPORT = /(import\s+(?:type\s+)?\{)([^}]*)(\}\s*from\s*["']~encore\/clients["'])/g;
const MOCK_CALL = /\bvi\.(?:mock|doMock)\(\s*(["'])~encore\/clients\1/g;

/** The end of the call whose arguments start at `from` (the index after its matching `)`). */
function callEnd(text, from) {
  let depth = 1;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return text.length;
}

/**
 * Renames the Encore services in one text: `new Service("old")`, the bindings imported from `~encore/clients` (kept under their old
 * local name: `{ reception as frontdesk }`, so every caller compiles unchanged) and the keys of a `vi.mock("~encore/clients")` factory.
 * String literals are never touched, so a database named like its service keeps its name.
 */
export function renameEncoreText(f, text, renames) {
  let next = text;
  const byName = new Map(renames.map((r) => [r.from, r.to]));
  const byIdent = new Map(renames.map((r) => [r.clientFrom, r.clientTo]));
  if (f.endsWith("encore.service.ts"))
    next = next.replace(/(new\s+Service\(\s*)(["'])([^"']+)\2/, (all, head, q, name) =>
      byName.has(name) ? `${head}${q}${byName.get(name)}${q}` : all,
    );
  if (!next.includes("~encore/clients")) return next;
  next = next.replace(CLIENT_IMPORT, (all, head, body, tail) => {
    const parts = body.split(",").map((p) => {
      const m = /^(\s*)(type\s+)?([A-Za-z_$][\w$]*)(\s+as\s+[A-Za-z_$][\w$]*)?(\s*)$/.exec(p);
      if (!m || !byIdent.has(m[3])) return p;
      return `${m[1]}${m[2] ?? ""}${byIdent.get(m[3])}${m[4] ?? ` as ${m[3]}`}${m[5]}`;
    });
    return head + parts.join(",") + tail;
  });
  let out = "";
  let last = 0;
  for (const m of next.matchAll(MOCK_CALL)) {
    const start = m.index + m[0].length;
    const end = callEnd(next, start);
    let seg = next.slice(start, end);
    for (const [from, to] of byIdent) {
      seg = seg.replace(new RegExp(`(?<![\\w$.])${from}(\\s*):(?!:)`, "g"), `${to}$1:`);
      seg = seg.replace(new RegExp(`([{,]\\s*)${from}(\\s*[,}])`, "g"), `$1${to}: ${from}$2`);
    }
    out += next.slice(last, start) + seg;
    last = end;
  }
  return last ? out + next.slice(last) : next;
}

/** Phase `encore`: Encore service names follow their folders (every caller and mock with them). */
export function applyEncoreRenames(repo, plan) {
  if (!plan.encoreRenames.length) return [];
  const edits = new Map();
  for (const f of trackedFiles(repo)) {
    if (!CODE.test(f) || isProtected(f) || !isRegular(repo, f)) continue;
    const text = read(repo, f);
    if (!text.includes("~encore/clients") && !f.endsWith("encore.service.ts")) continue;
    const next = renameEncoreText(f, text, plan.encoreRenames);
    if (next !== text) edits.set(f, next);
  }
  refuseResourceEdits(repo, edits);
  for (const [f, text] of edits) writeFileSync(join(repo, f), text);
  return [...edits.keys()];
}

/** Phase `globs`: the workspace globs the new folders need, added after the last `packages:` entry. */
export function applyWorkspaceGlobs(repo, plan) {
  const file = join(repo, "pnpm-workspace.yaml");
  if (!existsSync(file)) return [];
  const have = new Set(workspaceGlobs(repo));
  const missing = plan.workspaceGlobs.filter((g) => !have.has(g));
  if (!missing.length) return [];
  const lines = readFileSync(file, "utf8").split("\n");
  const start = lines.findIndex((l) => /^packages:\s*$/.test(l));
  let at = start + 1;
  while (at < lines.length && /^\s+-\s/.test(lines[at])) at++;
  lines.splice(at, 0, ...missing.map((g) => `  - "${g}"`));
  writeFileSync(file, lines.join("\n"));
  return missing;
}

const CLIMB_SPEC =
  /(\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+|\bvi\.(?:mock|doMock|importActual|importMock)\s*\(\s*)(["'])(\.\.\/\.\.\/[^"']*)\2/gm;

/** The members that take the `#*` import: every workspace member with a src/ folder (the services only with `includeGated`). */
export function hashMembers(repo, { includeGated = false } = {}) {
  const files = trackedFiles(repo);
  const idx = indexOf(files);
  return listMembers(repo, files).filter(
    (m) => idx.dirs.has(`${m.dir}/src`) && (includeGated || m.dir !== "services"),
  );
}

/**
 * Phase `imports`: one `"imports": {"#*": "./src/*"}` per member, then every climbing relative import (`../..` and deeper) that
 * stays inside the member's src/ becomes a `#` import; one into another member becomes its package name when that member exports
 * the subpath through a `./*` pattern. The rest is reported, never guessed.
 */
export function applyHashImports(repo, { includeGated = false } = {}) {
  const files = trackedFiles(repo);
  const idx = indexOf(files);
  const members = hashMembers(repo, { includeGated });
  const allMembers = listMembers(repo, files);
  const memberOf = (p) => {
    let best = null;
    for (const m of allMembers)
      if ((p === m.dir || p.startsWith(`${m.dir}/`)) && (!best || m.dir.length > best.dir.length))
        best = m;
    return best;
  };
  const manifests = [];
  const rewritten = [];
  const unresolved = [];
  for (const m of members) {
    const pkgFile = join(repo, m.dir, "package.json");
    const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
    if (pkg.imports?.[HASH_IMPORT.key] !== HASH_IMPORT.target) {
      pkg.imports = { ...pkg.imports, [HASH_IMPORT.key]: HASH_IMPORT.target };
      writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
      manifests.push(`${m.dir}/package.json`);
    }
    const src = `${m.dir}/src/`;
    for (const f of files) {
      if (!f.startsWith(src) || !CODE.test(f) || isProtected(f) || !isRegular(repo, f)) continue;
      const text = read(repo, f);
      if (!text.includes("../../")) continue;
      const next = text.replace(CLIMB_SPEC, (all, head, q, spec) => {
        const base = posix.normalize(posix.join(posix.dirname(f), spec));
        const hit = resolveTracked(idx, base);
        if (hit === null) {
          unresolved.push(`${f}: ${spec} (does not resolve)`);
          return all;
        }
        // TypeScript and the bundlers try the file (base, base.ts, ...) before the folder's index: `util/preferences`
        // next to a `util/preferences/` folder is preferences.tsx. A folder with no index does not resolve.
        const asFile = idx.files.has(base) || RESOLVE_EXT.some((e) => idx.files.has(base + e));
        const asIndex = RESOLVE_EXT.some((e) => idx.files.has(`${base}/index${e}`));
        if (!asFile && !asIndex) {
          unresolved.push(`${f}: ${spec} (a folder with no index)`);
          return all;
        }
        const target = asFile ? base : `${base}/index`;
        if (target.startsWith(src)) return `${head}${q}#${target.slice(src.length)}${q}`;
        const other = memberOf(target);
        if (other && other.dir !== m.dir) {
          const exp = other.pkg.exports;
          const pattern = exp && typeof exp === "object" ? exp["./*"] : undefined;
          if (typeof pattern === "string" && pattern.endsWith("*")) {
            const prefix = posix
              .normalize(posix.join(other.dir, pattern.slice(0, -1)))
              .replace(/\/+$/, "");
            const rel = target.startsWith(`${prefix}/`) ? target.slice(prefix.length + 1) : null;
            if (rel) return `${head}${q}${other.name}/${rel}${q}`;
          }
          unresolved.push(`${f}: ${spec} (into ${other.name}, no ./* export covers it)`);
          return all;
        }
        unresolved.push(`${f}: ${spec} (outside the member's src/)`);
        return all;
      });
      if (next !== text) {
        writeFileSync(join(repo, f), next);
        rewritten.push(f);
      }
    }
  }
  return { manifests, rewritten, unresolved };
}

/** Phase `lint`: the report-only rule against climbing imports, added once to the root oxlint config. */
export function applyLintRule(repo) {
  const file = join(repo, ".oxlintrc.jsonc");
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf8");
  if (text.includes(LINT_MARKER)) return false;
  const at = text.search(/^ {2}"rules":\s*\{\s*$/m);
  if (at < 0) throw new Error(".oxlintrc.jsonc: no top-level rules block for the Window C rule");
  const lineEnd = text.indexOf("\n", at) + 1;
  writeFileSync(file, text.slice(0, lineEnd) + LINT_RULE + text.slice(lineEnd));
  return true;
}

/** Registry phase, catalog: the presets pinned exactly in the `stackra` catalog of pnpm-workspace.yaml; returns the names changed. */
export function applyRegistryCatalog(repo, registry = REGISTRY, { dryRun = false } = {}) {
  const file = join(repo, "pnpm-workspace.yaml");
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, "utf8").split("\n");
  let top = lines.findIndex((l) => /^catalogs:\s*$/.test(l));
  if (top < 0) {
    lines.push("catalogs:");
    top = lines.length - 1;
  }
  const head = new RegExp(`^ {2}["']?${escapeRe(registry.catalog)}["']?:\\s*$`);
  let start = -1;
  for (let i = top + 1; i < lines.length && (lines[i] === "" || /^\s/.test(lines[i])); i++)
    if (head.test(lines[i])) start = i;
  if (start < 0) {
    let end = top + 1;
    while (end < lines.length && /^\s+\S/.test(lines[end])) end++;
    lines.splice(end, 0, `  ${registry.catalog}:`);
    start = end;
  }
  let end = start + 1;
  while (end < lines.length && /^ {4}/.test(lines[end])) end++;
  const changed = [];
  for (const [name, version] of Object.entries(registry.pins)) {
    const re = new RegExp(`^ {4}["']?${escapeRe(name)}["']?:\\s*(.*)$`);
    const line = `    "${name}": ${version}`;
    let at = -1;
    for (let i = start + 1; i < end; i++) if (re.test(lines[i])) at = i;
    if (at >= 0) {
      const current = re
        .exec(lines[at])[1]
        .replace(/\s+#.*$/, "")
        .replace(/["']/g, "")
        .trim();
      if (current !== version) {
        lines[at] = line;
        changed.push(name);
      }
    } else {
      lines.splice(end, 0, line);
      end++;
      changed.push(name);
    }
  }
  if (changed.length && !dryRun) writeFileSync(file, lines.join("\n"));
  return changed;
}

/** Registry phase, root manifest: every pinned preset is a root devDependency taken from the catalog. */
export function applyRegistryDevDeps(repo, registry = REGISTRY, { dryRun = false } = {}) {
  const file = join(repo, "package.json");
  if (!existsSync(file)) return [];
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  const dev = { ...pkg.devDependencies };
  const want = `catalog:${registry.catalog}`;
  const added = Object.keys(registry.pins).filter((n) => dev[n] !== want);
  if (!added.length || dryRun) return added;
  const keys = Object.keys(dev);
  const wasSorted = keys.every((k, i) => i === 0 || keys[i - 1] <= k);
  for (const n of added) dev[n] = want;
  pkg.devDependencies = wasSorted
    ? Object.fromEntries(Object.entries(dev).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : dev;
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  return added;
}

/** Registry phase, oxlint: the root config extends the @stackra/oxlint-config boundaries preset (local rules still override it). */
export function applyOxlintExtends(repo, registry = REGISTRY, { dryRun = false } = {}) {
  const file = join(repo, ".oxlintrc.jsonc");
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf8");
  if (text.includes(registry.oxlintExtends)) return false;
  if (dryRun) return true;
  let next;
  if (/^\s*"extends"\s*:\s*\[/m.test(text))
    next = text.replace(/("extends"\s*:\s*\[)/, `$1"${registry.oxlintExtends}", `);
  else {
    const schema = text.search(/^\s*"\$schema"[^\n]*\n/m);
    const at = schema >= 0 ? text.indexOf("\n", schema + 1) + 1 : text.indexOf("{") + 2;
    next = `${text.slice(0, at)}  "extends": ["${registry.oxlintExtends}"],\n${text.slice(at)}`;
  }
  writeFileSync(file, next);
  return true;
}

/** Registry phase, root files: .oxfmtrc.jsonc and lefthook.yml copied byte for byte from a Stackra template checkout (skipped without one). */
export function applyTemplateFiles(
  repo,
  registry = REGISTRY,
  template = null,
  { dryRun = false } = {},
) {
  if (!template) return null;
  const out = [];
  for (const f of registry.templateFiles) {
    const src = join(template, f);
    if (!existsSync(src)) throw new Error(`the Stackra template has no ${f} (${template})`);
    const data = readFileSync(src);
    const dst = join(repo, f);
    if (existsSync(dst) && readFileSync(dst).equals(data)) continue;
    if (!dryRun) writeFileSync(dst, data);
    out.push(f);
  }
  return out;
}

/** Gated phase: the shared services kit becomes the package @academorix/service-kit and every `#lib/` specifier names it. */
export function applyServiceKitPackage(repo) {
  const dir = SERVICE_KIT.to;
  if (!exists(repo, dir)) return [];
  const changed = [];
  const pkgFile = join(repo, dir, "package.json");
  if (!existsSync(pkgFile)) {
    const pkg = {
      name: SERVICE_KIT.name,
      version: "0.0.0",
      private: true,
      type: "module",
      exports: { "./*": "./*" },
      imports: { "#*": "./*" },
    };
    writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
    git(repo, ["add", "--", `${dir}/package.json`]);
    changed.push(`${dir}/package.json`);
  }
  const svcPkgFile = join(repo, "services/package.json");
  if (existsSync(svcPkgFile)) {
    const pkg = JSON.parse(readFileSync(svcPkgFile, "utf8"));
    if (!pkg.dependencies?.[SERVICE_KIT.name]) {
      pkg.dependencies = { ...pkg.dependencies, [SERVICE_KIT.name]: "workspace:*" };
      writeFileSync(svcPkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
      changed.push("services/package.json");
    }
  }
  const re = new RegExp(`(["'])${escapeRe(SERVICE_KIT.alias)}`, "g");
  for (const f of trackedFiles(repo)) {
    if (!f.startsWith("services/") || !CODE.test(f) || !isRegular(repo, f)) continue;
    const text = read(repo, f);
    if (!text.includes(SERVICE_KIT.alias)) continue;
    const next = text.replace(re, `$1${SERVICE_KIT.name}/`);
    if (next !== text) {
      writeFileSync(join(repo, f), next);
      changed.push(f);
    }
  }
  return changed;
}

/** The differences between two resource inventories, one line each. */
export function resourceDiff(before, after) {
  const lines = [];
  for (const svc of new Set([...Object.keys(before), ...Object.keys(after)])) {
    for (const kind of new Set([
      ...Object.keys(before[svc] ?? {}),
      ...Object.keys(after[svc] ?? {}),
    ])) {
      const a = new Set(before[svc]?.[kind] ?? []);
      const b = new Set(after[svc]?.[kind] ?? []);
      for (const n of a) if (!b.has(n)) lines.push(`${svc} ${kind} "${n}" disappears`);
      for (const n of b) if (!a.has(n)) lines.push(`${svc} ${kind} "${n}" appears`);
    }
  }
  return lines.sort();
}

/** Fails when an Encore resource name differs from the plan's snapshot (a renamed resource is a new, empty one). */
export function assertResources(repo, plan) {
  const finalName = (n) => serviceRule(n)?.name ?? n;
  const now = resourceInventory(repo, trackedFiles(repo), finalName);
  const diff = resourceDiff(plan.resources, now);
  if (diff.length)
    throw new Error(
      `Window C: an Encore resource name would change (a renamed resource is a new, empty one):\n${diff.join("\n")}`,
    );
  return true;
}

export const PHASES = [
  "units",
  "packages",
  "encore",
  "globs",
  "imports",
  "lint",
  "registry",
  "gated",
];

/**
 * Applies the plan. Each phase is idempotent; the resource names are checked after every run and a change fails it.
 * `includeGated` also runs the steps held for the Encore pilot (the service-kit package and `#` imports inside services);
 * `template` is a Stackra template checkout to copy the root tool files from (the copy is skipped without it).
 */
export function applyWindowCPlan(
  repo,
  plan,
  { phase = "all", includeGated = false, template = null } = {},
) {
  if (plan.unplaced.length)
    throw new Error(`services without a rule:\n${plan.unplaced.join("\n")}`);
  if (plan.conflicts.length) throw new Error(`conflicts:\n${plan.conflicts.join("\n")}`);
  const run = (p) => phase === "all" || phase === p;
  const out = {};
  if (run("units")) out.units = applyUnits(repo, plan, { includeGated });
  if (run("packages")) out.packages = applyPackageRenames(repo, plan);
  if (run("encore")) out.encore = applyEncoreRenames(repo, plan);
  if (run("globs")) out.globs = applyWorkspaceGlobs(repo, plan);
  if (run("gated") && includeGated) out.gated = applyServiceKitPackage(repo);
  if (run("imports")) out.imports = applyHashImports(repo, { includeGated });
  if (run("lint")) out.lint = applyLintRule(repo);
  if (run("registry")) {
    const registry = plan.registry ?? REGISTRY;
    out.registry = [
      ...applyRegistryCatalog(repo, registry).map((n) => `catalog ${n}`),
      ...applyRegistryDevDeps(repo, registry).map((n) => `devDependency ${n}`),
      ...(applyOxlintExtends(repo, registry) ? ["oxlint extends"] : []),
    ];
    out.template = applyTemplateFiles(repo, registry, template);
  }
  assertResources(repo, plan);
  return out;
}

/** What is still to apply, counted (for --check). */
export function pendingCount(repo, plan, { includeGated = false, template = null } = {}) {
  const registry = plan.registry ?? REGISTRY;
  const dry = { dryRun: true };
  const registryPending =
    applyRegistryCatalog(repo, registry, dry).length +
    applyRegistryDevDeps(repo, registry, dry).length +
    (applyOxlintExtends(repo, registry, dry) ? 1 : 0) +
    (applyTemplateFiles(repo, registry, template, dry)?.length ?? 0);
  const files = trackedFiles(repo);
  const names = new Set(listServices(repo, files).map((s) => s.name));
  const pkgs = new Set(listMembers(repo, files).map((m) => m.name));
  const globs = new Set(workspaceGlobs(repo));
  const lint =
    exists(repo, ".oxlintrc.jsonc") && !read(repo, ".oxlintrc.jsonc").includes(LINT_MARKER);
  const hash = hashMembers(repo, { includeGated }).filter(
    (m) => m.pkg.imports?.[HASH_IMPORT.key] !== HASH_IMPORT.target,
  ).length;
  return (
    pendingUnits(repo, plan, { includeGated }).length +
    plan.encoreRenames.filter((r) => names.has(r.from)).length +
    plan.packageRenames.filter((r) => pkgs.has(r.from)).length +
    plan.workspaceGlobs.filter((g) => !globs.has(g)).length +
    hash +
    (lint ? 1 : 0) +
    registryPending
  );
}

// ---------------------------------------------------------------- the carve-out report

const CLIENT_BINDINGS = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']~encore\/clients["']/g;
const PKG_SPEC =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)(["'])(@academorix\/[\w.-]+)/gm;

/**
 * The import and call graph under the plan's layout: which platform service or shared package only one product uses, which
 * product service another product (or platform) depends on, and every cross-product edge the layout makes illegal
 * (a product may use itself, services/platform and packages/shared only).
 */
export function carveOutReport(repo, plan) {
  const files = trackedFiles(repo);
  const map = makeMapper([...plan.units, ...plan.gated]);
  const services = listServices(repo, files);
  const members = listMembers(repo, files);
  const byIdent = new Map(services.map((s) => [clientIdent(s.name), s]));
  const byPkg = new Map(members.map((m) => [m.name, m]));
  const units = [
    ...services.map((s) => ({
      dir: s.dir,
      label: `service ${serviceRule(s.name)?.name ?? s.name}`,
    })),
    ...members.filter((m) => m.dir !== "services").map((m) => ({ dir: m.dir, label: m.name })),
  ].sort((a, b) => b.dir.length - a.dir.length);
  const unitOf = (f) => units.find((u) => f === u.dir || f.startsWith(`${u.dir}/`)) ?? null;
  const edges = new Map(); // "from|to" -> { from, to, fromProduct, toProduct, sites }
  const add = (fromUnit, toDir, toLabel) => {
    const fromProduct = productOf(map(fromUnit.dir));
    const toProduct = productOf(map(toDir));
    if (!fromProduct || !toProduct || fromUnit.label === toLabel) return;
    const key = `${fromUnit.label}|${toLabel}`;
    const e = edges.get(key) ?? {
      from: fromUnit.label,
      to: toLabel,
      fromProduct,
      toProduct,
      sites: 0,
    };
    e.sites++;
    edges.set(key, e);
  };
  for (const f of files) {
    if (!CODE.test(f) || f.endsWith(".d.ts") || !isRegular(repo, f)) continue;
    const u = unitOf(f);
    if (!u) continue;
    const text = read(repo, f);
    if (text.includes("~encore/clients"))
      for (const m of text.matchAll(CLIENT_BINDINGS))
        for (const part of m[1].split(",")) {
          const id = /^\s*(?:type\s+)?([A-Za-z_$][\w$]*)/.exec(part)?.[1];
          const s = id && byIdent.get(id);
          if (s) add(u, s.dir, `service ${serviceRule(s.name)?.name ?? s.name}`);
        }
    if (text.includes("@academorix/"))
      for (const m of text.matchAll(PKG_SPEC)) {
        const target = byPkg.get(m[2]);
        if (target && target.dir !== "services") add(u, target.dir, target.name);
      }
  }
  const list = [...edges.values()].sort((a, b) => (a.from + a.to < b.from + b.to ? -1 : 1));
  const users = new Map();
  for (const e of list) {
    if (!users.has(e.to)) users.set(e.to, { product: e.toProduct, products: new Set() });
    users.get(e.to).products.add(e.fromProduct);
  }
  const usedByOne = [];
  const usedByOthers = [];
  for (const [label, { product, products }] of users) {
    const productUsers = [...products].filter((p) => PRODUCTS.includes(p));
    if (
      (product === "platform" || product === "shared") &&
      productUsers.length === 1 &&
      !products.has("platform")
    )
      usedByOne.push({ unit: label, product: productUsers[0] });
    if (PRODUCTS.includes(product)) {
      const others = [...products].filter((p) => p !== product);
      if (others.length) usedByOthers.push({ unit: label, product, usedBy: others.sort() });
    }
  }
  const legal = (from, to) => from === to || to === "platform" || to === "shared";
  const illegal = list.filter((e) => !legal(e.fromProduct, e.toProduct));
  return {
    platformUsedByOneProduct: usedByOne.sort(sortBy("unit")),
    productUsedByOthers: usedByOthers.sort(sortBy("unit")),
    illegalEdges: illegal,
    illegalSites: illegal.reduce((n, e) => n + e.sites, 0),
  };
}

/** The top two levels of the tree after the plan (from git's file list mapped through every move). */
export function treeAfter(repo, plan) {
  const map = makeMapper([...plan.units, ...plan.gated]);
  const out = new Set();
  for (const f of trackedFiles(repo)) {
    const parts = map(f).split("/");
    if (parts.length > 2) out.add(`${parts[0]}/${parts[1]}`);
  }
  return [...out].sort();
}
