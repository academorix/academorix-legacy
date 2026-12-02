// Academorix file contract:
// Purpose: applies the docs map: git mv of every moved and rescued file, git rm of every deleted and merged one, the reference rewrite over every tracked text file, the exact-text fixups, and the index of the internal collection.
// Boundary: idempotent (a second run moves nothing and rewrites nothing); only git mv, git rm, plain text edits and the workspace oxfmt over the files it wrote; never reads .env files or secrets; skips the files docs-homes.config.mjs lists.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fixups as defaultFixups } from "../../../config/structure/docs-fixups.config.mjs";
import * as defaults from "../../../config/structure/docs-homes.config.mjs";
import { collectionOf } from "./docs-plan.function.mjs";
import { makeMapper, rewriteReferences, treeOracle } from "./docs-rewrite.function.mjs";
import { isFrozenRecordPath } from "./migration-record.function.mjs";

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

export const tracked = (root) => git(root, "ls-files").split("\n").filter(Boolean);

/** The files that name a docs path at all, plus the ones that move (a sibling link carries no "docs"). */
function candidates(root) {
  let listed = "";
  try {
    listed = git(root, "grep", "-lIz", "-e", "docs", "--", ".");
  } catch {
    /* exit 1: nothing found */
  }
  return listed.split("\0").filter(Boolean);
}

function skipped(path, cfg) {
  if (cfg.SKIP_PATTERNS.some((re) => re.test(path))) return true;
  return cfg.KEEP_OLD_PATHS.some((k) => k.path === path && k.keep === "none");
}

/** Every file a SHA256SUMS names: an approved text whose bytes are pinned. */
function pinnedFiles(root, list) {
  const out = new Set();
  for (const sums of list.filter((f) => f.endsWith("/SHA256SUMS"))) {
    const text = readFileSync(join(root, sums), "utf8");
    for (const line of text.split("\n")) {
      const m = /^[0-9a-f]{64}\s+\*?(.+)$/.exec(line.trim());
      if (m) out.add(`${dirname(sums)}/${m[1]}`);
    }
  }
  return out;
}

/** Removes the folders a move left empty under `dir` (and `dir` itself when it ends up empty); never a file. */
function pruneEmpty(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return;
  for (const name of readdirSync(dir)) pruneEmpty(join(dir, name));
  if (readdirSync(dir).length === 0) rmdirSync(dir);
}

/** The files the pre-commit oxfmt job checks (lefthook.yml's glob); .oxfmtrc.jsonc's ignorePatterns still apply. */
const FORMATTED = /\.(ts|tsx|js|mjs|cjs|json|jsonc|md|mdx|yaml|yml|css)$/;

/** The written files oxfmt formats, once each, sorted. */
export function formattable(paths) {
  return [...new Set(paths)].filter((p) => FORMATTED.test(p)).sort();
}

/**
 * Formats the files the apply wrote with the workspace oxfmt and the repository's .oxfmtrc.jsonc (a rewritten path can
 * lengthen a line past the print width). Returns how many could not be formatted (no workspace oxfmt, or oxfmt failed),
 * so the apply can say so instead of leaving the pre-commit hook to find them.
 */
function formatWritten(root, paths) {
  const files = formattable(paths).filter((p) => existsSync(join(root, p)));
  const formatter = join(root, "node_modules/.bin/oxfmt");
  if (!files.length) return 0;
  if (!existsSync(formatter)) return files.length;
  let failed = 0;
  for (let i = 0; i < files.length; i += 100) {
    const batch = files.slice(i, i + 100);
    try {
      execFileSync(
        formatter,
        ["-c", ".oxfmtrc.jsonc", "--no-error-on-unmatched-pattern", ...batch],
        {
          cwd: root,
          stdio: "ignore",
        },
      );
    } catch {
      failed += batch.length;
    }
  }
  return failed;
}

/** The old paths still in the tree, i.e. decisions not applied yet. */
export function pendingMoves(root, plan) {
  const now = new Set(tracked(root));
  return Object.keys(plan.files).filter((from) => now.has(from));
}

/**
 * The rewrite of every candidate file for the decisions in `active` (moving now or moved before), without writing.
 * @returns {{ texts: Map<string, { to: string, text: string }>, notes: string[] }} keyed by the old path.
 */
export function planRewrites(root, plan, { active, moving, cfg = defaults }) {
  const now = tracked(root);
  const nowSet = new Set(now);
  // The old tree: today's files plus the ones a run before moved away, so a stale reference still resolves.
  const done = Object.keys(plan.files).filter((f) => !nowSet.has(f));
  const exists = treeOracle([...now, ...done]);
  const mapper = makeMapper(plan, active);
  const pinned = pinnedFiles(root, now);
  // A moving file names its siblings by relative links that carry no "docs": it is read too.
  const files = new Set([...candidates(root), ...[...moving].filter((f) => nowSet.has(f))]);
  const texts = new Map();
  const notes = [];
  const index = `${plan.internalRoot}/README.md`; // written from the map, old paths and all
  for (const file of [...files].sort()) {
    // a frozen record is never rewritten: an applied migration, or a versioned legal record folder's file, pinned by
    // SHA256SUMS or not (its CHANGES.md, README)
    if (file === index || skipped(file, cfg) || pinned.has(file) || isFrozenRecordPath(file))
      continue;
    const e = moving.has(file) ? plan.files[file] : undefined;
    if (e && !e.to) continue; // deleted or merged: nothing to rewrite
    const newFile = e?.to ?? file;
    let text;
    try {
      text = readFileSync(join(root, file), "utf8");
    } catch {
      continue;
    }
    if (text.includes("\0")) continue; // binary
    const keep = cfg.KEEP_OLD_PATHS.find((k) => k.path === file)?.keep === "live" ? "live" : "all";
    const r = rewriteReferences({ text, file, newFile, exists, mapper, keep });
    for (const n of r.notes) notes.push(`${file}:${n.line}  ${n.token}  (${n.why})`);
    if (r.text !== text || newFile !== file) texts.set(file, { to: newFile, text: r.text });
  }
  return { texts, notes };
}

/** References that still name an old path of an applied decision (what --check counts and --apply fixes). */
export function staleReferences(root, plan, cfg = defaults) {
  const now = new Set(tracked(root));
  const active = new Set(Object.keys(plan.files).filter((f) => !now.has(f)));
  if (!active.size) return [];
  const { texts } = planRewrites(root, plan, { active, moving: new Set(), cfg });
  return [...texts.keys()];
}

/** The exact-text fixups that still apply (their file exists, holds `from` and does not hold `to` yet). */
export function pendingFixups(root, fixups = defaultFixups) {
  return fixups.filter((f) => {
    const p = join(root, f.file);
    if (!existsSync(p)) return false;
    const text = readFileSync(p, "utf8");
    return text.includes(f.from) && !text.includes(f.to);
  });
}

/** The index of the internal collection, made from the map (so a replay writes the same bytes). */
export function internalIndex(plan) {
  const lines = [
    "# Internal documents",
    "",
    "The internal collection of `apps/academorix/docs`: architecture decision records, runbooks, security, policies, DPIAs, specs and",
    "standards. It is read in the repository and is never part of the public Help Centre: `source.config.ts` builds only",
    `\`${plan.publicRoot.replace("apps/academorix/docs/", "")}\`, and \`scripts/check-public-build.mjs\` fails the build when any`,
    "document of this folder reaches the build output (`scripts/public-build.test.mjs` tests the check).",
    "",
    "Moved here from the root `docs/` folder by `academorix structure docs` (Window B, ACA-2841; the map is",
    "`.generated/structure/docs.json`), the architecture decision records included: the repository has no root `docs/`",
    "folder. `docs/plans` and `docs/history` were deleted: Linear holds the plans and git keeps",
    `the history. A reference to a deleted document is written \`${plan.removedAt}:<path>\`; read it with`,
    `\`git show ${plan.removedAt}:<path>\`.`,
    "",
    "| Folder | What it holds | Files |",
    "| --- | --- | --- |",
  ];
  for (const [name, c] of Object.entries(plan.collections)) {
    if (c.kind !== "internal") continue;
    lines.push(`| [${name}/](${name}/) | ${c.purpose} | ${c.moved} |`);
  }
  lines.push(
    "",
    "Kept from the deleted folders, because live code, a test, an ADR or an AGENTS.md references them:",
    "",
  );
  for (const r of plan.rescues) lines.push(`- \`${r.from}\` is now \`${r.to}\`: ${r.why}.`);
  lines.push("", "Merged duplicates (every reference names the file kept):", "");
  for (const m of plan.merges) lines.push(`- \`${m.from}\` into \`${m.into}\`: ${m.why}.`);
  lines.push("");
  return lines.join("\n");
}

/**
 * Applies the decisions still pending (all, or one collection with `only`), then, once nothing is left to move, the
 * fixups and the index of the internal collection; every file it wrote is formatted with oxfmt.
 * @returns {{ moved: number, removed: number, rewritten: number, fixups: number, unformatted: number, notes: string[] }}
 */
export function applyDocs(root, plan, { only, cfg = defaults, fixups = defaultFixups } = {}) {
  const pending = pendingMoves(root, plan);
  const moving = new Set(only ? pending.filter((f) => collectionOf(f) === only) : pending);
  const now = new Set(tracked(root));
  const active = new Set(Object.keys(plan.files).filter((f) => !now.has(f) || moving.has(f)));
  const { texts, notes } = planRewrites(root, plan, { active, moving, cfg });
  let moved = 0;
  let removed = 0;
  for (const from of [...moving].sort()) {
    const e = plan.files[from];
    if (e.to) {
      mkdirSync(join(root, dirname(e.to)), { recursive: true });
      git(root, "mv", from, e.to);
      moved += 1;
    } else {
      git(root, "rm", "-q", from);
      removed += 1;
    }
  }
  for (const { to, text } of texts.values()) writeFileSync(join(root, to), text);
  pruneEmpty(join(root, cfg.DOCS_ROOT));
  const written = [...texts.values()].map((t) => t.to);
  // A pilot (--only) moves one collection; the fixups and the index wait for the last collection.
  if (pendingMoves(root, plan).length) {
    const unformatted = formatWritten(root, written);
    return { moved, removed, rewritten: texts.size, fixups: 0, unformatted, notes };
  }
  let fixed = 0;
  for (const f of pendingFixups(root, fixups)) {
    const p = join(root, f.file);
    const text = readFileSync(p, "utf8");
    // A function replacer: a `$'` or `$&` in the new text (a shell pattern) is text, never a replacement pattern.
    writeFileSync(p, f.all ? text.split(f.from).join(f.to) : text.replace(f.from, () => f.to));
    written.push(f.file);
    fixed += 1;
  }
  const index = join(root, plan.internalRoot, "README.md");
  if (existsSync(join(root, plan.internalRoot))) {
    const want = internalIndex(plan);
    if (!existsSync(index) || readFileSync(index, "utf8") !== want) writeFileSync(index, want);
  }
  written.push(`${plan.internalRoot}/README.md`);
  const unformatted = formatWritten(root, written);
  return { moved, removed, rewritten: texts.size, fixups: fixed, unformatted, notes };
}
