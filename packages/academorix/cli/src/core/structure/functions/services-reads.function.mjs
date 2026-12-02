// Academorix file contract:
// Purpose: repairs the relative paths a file of the services reads at run time (`join(__dirname, "../actions/api.ts")`, `new URL("../database/x.sql", import.meta.url)`, `join(here, "..", "..", "modules", "a.ts")`) after a file or a folder of the products pass moved or took its kind suffix.
// Boundary: a path literal is changed only when it no longer resolves from where its file stands now and its old target (resolved from where the file stood before) lands on a file the plan moved; a literal that resolves is never touched, so a second run changes nothing; nothing outside services/ is read.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (sections 3 and 11), packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, posix } from "node:path";

const CODE = /\.[cm]?[jt]sx?$/;
const _BASES = new Set(["__dirname", "here", "import.meta.dirname", "HERE", "thisDir"]);
const norm = (p) => posix.normalize(p.split("\\").join("/"));

/**
 * The two maps a plan gives, as functions over repo-relative paths: `toNew(oldPath)` (unit folder swapped, then the rename of the file)
 * and `toOld(newPath)` (the inverse). A path the plan does not move answers itself.
 */
export function planMaps(plan) {
  const units = [...(plan.units ?? [])].sort((a, b) => b.from.length - a.from.length);
  const unitsNew = [...units].sort((a, b) => b.to.length - a.to.length);
  const renameFwd = new Map();
  const renameBack = new Map();
  for (const r of plan.renames ?? [])
    for (const [from, to] of r.moves) {
      renameFwd.set(`${r.unit}/${from}`, `${r.unit}/${to}`);
      renameBack.set(`${r.unit}/${to}`, `${r.unit}/${from}`);
    }
  const swap = (path, list, a, b) => {
    for (const u of list)
      if (path === u[a] || path.startsWith(`${u[a]}/`)) return u[b] + path.slice(u[a].length);
    return path;
  };
  return {
    toNew: (p) => {
      const mid = swap(p, units, "from", "to");
      return renameFwd.get(mid) ?? mid;
    },
    toOld: (p) => swap(renameBack.get(p) ?? p, unitsNew, "to", "from"),
  };
}

/** `../a/b` from `fromDir` (both repo-relative posix paths) as a relative specifier. */
function relativeSpec(fromDir, target) {
  const r = posix.relative(fromDir, target);
  return r.startsWith(".") ? r : `./${r}`;
}

const SINGLE = /(["'])(\.{1,2}\/[^"'`\n$\\]*)\1/g;
const MULTI =
  /\b(join|resolve)\(\s*(__dirname|here|import\.meta\.dirname|HERE|thisDir)((?:\s*,\s*"[^"\\\n]*")+)\s*\)/g;

/**
 * The text of one file with its broken relative paths pointed at the moved files.
 * @param repo - repository root; `file` - repo-relative final path; `maps` - `planMaps(plan)`.
 * @returns the new text, or null when nothing changes.
 */
export function repairFileReads(repo, file, text, maps) {
  const finalDir = posix.dirname(file);
  const oldDir = posix.dirname(maps.toOld(file));
  const exists = (rel) => existsSync(join(repo, rel));
  /** The new path a read target moved to, when the old one is the broken one; null otherwise. */
  const fix = (rel) => {
    const here = norm(posix.join(finalDir, rel));
    if (exists(here.replace(/\/$/, ""))) return null;
    const old = norm(posix.join(oldDir, rel)).replace(/\/$/, "");
    const next = maps.toNew(old);
    if (next === old && finalDir === oldDir) return null;
    if (!exists(next)) return null;
    const out = relativeSpec(finalDir, next);
    return rel.endsWith("/") ? `${out}/` : out;
  };
  let changed = false;
  let out = text.replace(SINGLE, (all, q, rel) => {
    const next = fix(rel);
    if (next === null || next === rel) return all;
    changed = true;
    return `${q}${next}${q}`;
  });
  out = out.replace(MULTI, (all, fn, base, rest) => {
    const args = [...rest.matchAll(/"([^"\\\n]*)"/g)].map((m) => m[1]);
    const rel = args.join("/");
    if (!args.length || (args[0] !== ".." && args[0] !== ".")) return all;
    const next = fix(rel);
    if (next === null || next === rel) return all;
    changed = true;
    const parts = next.split("/").filter((p) => p !== ".");
    return `${fn}(${base}, ${parts.map((p) => JSON.stringify(p)).join(", ")})`;
  });
  return changed ? out : null;
}

/** Repairs every file under services/ (tracked, code); returns the repo-relative files changed. */
export function repairRelativeReads(repo, plan, { dryRun = false } = {}) {
  const maps = planMaps(plan);
  const listed = execFileSync("git", ["ls-files", "-z", "--", "services"], {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const changed = [];
  for (const f of listed.split("\0")) {
    if (!f || !CODE.test(f) || !existsSync(join(repo, f))) continue;
    const text = readFileSync(join(repo, f), "utf8");
    if (!text.includes("..") && !text.includes("./")) continue;
    const next = repairFileReads(repo, f, text, maps);
    if (next === null) continue;
    changed.push(f);
    if (!dryRun) writeFileSync(join(repo, f), next);
  }
  return changed;
}
