// Academorix file contract:
// Purpose: the planner of `academorix structure docs`: every tracked file under docs/ gets one decision (moves to its collection, is kept from a deleted folder, merges into a duplicate, or is deleted) unless its folder stays (the ADRs), checked for collisions, as the reviewable map .generated/structure/docs.json.
// Boundary: pure; the caller passes the tracked paths and the committed map. A file already applied keeps its committed decision, so the map reads the same before, during and after the move.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import * as defaults from "../../config/structure/docs-homes.config.mjs";

/**
 * The decision for one old docs path, or null when no rule covers it.
 * @returns {{ to: string } | { mergeInto: string } | { delete: true } | null}
 */
export function entryFor(path, cfg = defaults) {
  const rescue = cfg.RESCUES.find((r) => path === r.from || path.startsWith(`${r.from}/`));
  if (rescue) return { to: rescue.to + path.slice(rescue.from.length) };
  const merge = cfg.MERGES.find((m) => m.from === path);
  if (merge) return { mergeInto: merge.into };
  const parts = path.split("/");
  if (parts.length < 3 || parts[0] !== cfg.DOCS_ROOT) return null; // a loose file under docs/ needs a decision
  if (cfg.DELETED.includes(parts[1])) return { delete: true };
  if (Object.hasOwn(cfg.INTERNAL_COLLECTIONS, parts[1]))
    return { to: cfg.INTERNAL_ROOT + path.slice(cfg.DOCS_ROOT.length) };
  return null;
}

/** True for a file of a folder that stays where it is (docs/adr): it has no decision in the map. */
export const staysPut = (path, cfg = defaults) =>
  path.startsWith(`${cfg.DOCS_ROOT}/`) && Object.hasOwn(cfg.STAYS ?? {}, path.split("/")[1]);

/** The collection (first folder under docs/) an old path belongs to. */
export const collectionOf = (path) => path.split("/")[1];

/**
 * The map for a tree.
 * @param {{ tracked: string[], committed?: object | null, cfg?: typeof defaults }} input
 * @throws listing every unclassified file, collision or dangling merge.
 */
export function buildDocsPlan({ tracked, committed = null, cfg = defaults }) {
  const trackedSet = new Set(tracked);
  const files = {};
  const problems = [];
  for (const p of tracked) {
    if (!p.startsWith(`${cfg.DOCS_ROOT}/`) || staysPut(p, cfg)) continue;
    const e = entryFor(p, cfg);
    if (e) files[p] = e;
    else problems.push(`unclassified (add its folder to docs-homes.config.mjs): ${p}`);
  }
  // Applied before: the committed decision is the record of where the file went.
  for (const [from, e] of Object.entries(committed?.files ?? {}))
    if (!trackedSet.has(from) && !Object.hasOwn(files, from)) files[from] = e;

  const targets = new Map();
  const lower = new Map(tracked.map((t) => [t.toLowerCase(), t]));
  for (const [from, e] of Object.entries(files)) {
    if (e.mergeInto && !files[e.mergeInto]?.to)
      problems.push(`merge target is not a moved file: ${from} -> ${e.mergeInto}`);
    if (!e.to) continue;
    const key = e.to.toLowerCase(); // macOS checkouts are case-insensitive
    if (targets.has(key))
      problems.push(`two files move to ${e.to}: ${targets.get(key)} and ${from}`);
    targets.set(key, from);
    const clash = lower.get(key);
    if (clash && trackedSet.has(from) && clash !== from)
      problems.push(`target already exists: ${e.to} (${clash})`);
  }
  if (problems.length) throw new Error(`docs map refused:\n  ${problems.join("\n  ")}`);

  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  const collections = {};
  for (const [from, e] of Object.entries(sorted)) {
    const name = collectionOf(from);
    const c = (collections[name] ??= {
      kind: cfg.DELETED.includes(name) ? "deleted" : "internal",
      home: cfg.DELETED.includes(name) ? null : `${cfg.INTERNAL_ROOT}/${name}`,
      purpose: cfg.INTERNAL_COLLECTIONS[name] ?? "Linear holds the plans; git keeps the history",
      files: 0,
      moved: 0,
      rescued: 0,
      merged: 0,
      deleted: 0,
    });
    c.files += 1;
    if (e.mergeInto) c.merged += 1;
    else if (e.delete) c.deleted += 1;
    else if (cfg.RESCUES.some((r) => from === r.from || from.startsWith(`${r.from}/`)))
      c.rescued += 1;
    else c.moved += 1;
  }
  const total = (k) => Object.values(collections).reduce((n, c) => n + c[k], 0);
  return {
    area: "docs",
    note: "Window B (ACA-2841): the root docs/ folders move into apps/docs/src/internal, a collection the public Help Centre build excludes, except docs/adr, which stays (repo-level decision records cited by path); docs/plans and docs/history are deleted (Linear holds the plans, git keeps the history) except the files live code, a test, an ADR or an AGENTS.md references, which are kept in the internal collection; duplicates merge. Nothing that is public today changes. A reference to a deleted document is written <removedAt>:<path>, which git show reads.",
    removedAt: cfg.REMOVED_AT,
    internalRoot: cfg.INTERNAL_ROOT,
    publicRoot: cfg.PUBLIC_ROOT,
    stays: Object.entries(cfg.STAYS ?? {}).map(([folder, why]) => ({
      folder: `${cfg.DOCS_ROOT}/${folder}`,
      why,
    })),
    summary: {
      files: Object.keys(sorted).length,
      moved: total("moved"),
      rescued: total("rescued"),
      merged: total("merged"),
      deleted: total("deleted"),
    },
    collections: Object.fromEntries(
      Object.entries(collections).sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
    rescues: cfg.RESCUES.map((r) => ({
      from: r.from,
      to: r.to,
      why: r.why,
      referencedBy: r.referencedBy ?? [],
    })),
    merges: cfg.MERGES.map((m) => ({ from: m.from, into: m.into, why: m.why })),
    files: sorted,
  };
}
