// Academorix file contract:
// Purpose: the worker move (ACA-2841 step 7): the video analysis worker moves under workers/vision/ with the Python src layout (worker/ becomes src/worker/); plans the moves, rewrites every live reference, applies the few path fixups.
// Boundary: idempotent; git mv and text edits only; docs/adr, docs/plans, docs/history, docs/policies (hash-pinned legal text) and the committed structure plans are records and stay as written.
// Runtime: node
// Governing contract: .generated/structure/worker.json
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { workerFixups } from "../../config/worker-fixups.config.mjs";

export const OLD = ["workers", "video-analysis"].join("/");
export const NEW = "workers/vision/video-analysis";

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

// the worker engine itself names the old path as data
const SKIP = [
  /^packages\/academorix\/cli\/(src\/core\/structure\/worker-move|src\/commands\/structure\/worker|src\/config\/worker-fixups|__tests__\/core\/structure\/worker-move)/,
  /^docs\/(history|plans|adr|oversight|policies)\//,
  /^\.agents\/(specs|skills)\//,
  /^pnpm-lock\.yaml$/,
  /^\.generated\//,
  /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|pdf|zip|mp4|mov|patch|wasm)$/i,
];

/** Tracked text files that name the old folder (git grep exits 1 when none do). */
function oldPathFiles(root) {
  try {
    return git(root, "grep", "-lI", "-e", OLD, "--", ".").split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

/** New path of a tracked file under the old worker folder, or null. */
export function mapWorkerFile(path) {
  if (!path.startsWith(`${OLD}/`)) return null;
  const rest = path.slice(OLD.length + 1);
  return rest.startsWith("worker/") ? `${NEW}/src/${rest}` : `${NEW}/${rest}`;
}

/** New text of a path named in prose or config. */
export function mapWorkerText(text) {
  return text
    .replace(/workers\/video-analysis\/worker\//g, `${NEW}/src/worker/`)
    .replace(/workers\/video-analysis(?![\w-])/g, NEW);
}

export function buildWorkerPlan(root, committed = null) {
  const tracked = git(root, "ls-files", "workers").split("\n").filter(Boolean).sort();
  const legacy = tracked.filter((f) => mapWorkerFile(f) !== null);
  if (legacy.length === 0 && committed) return committed;
  const moves = {};
  for (const f of legacy) moves[f] = mapWorkerFile(f);
  return {
    version: 1,
    note: "Plan for the worker move (ACA-2841 step 7, owner ruling of 29 Nov: product folders in every layer). Moves and path edits only: no code, no dependency and no image content changes.",
    summary: { files: legacy.length, moved: Object.keys(moves).length },
    from: OLD,
    to: NEW,
    layout:
      "Python src layout: pyproject.toml, Dockerfile*, requirements-*.txt, runway.yaml, README.md and tests/ stay at the worker root; the package worker/ moves to src/worker/",
    moves,
  };
}

/** Live files that still name the old path, and fixups not yet applied. */
export function staleWorkerReferences(root) {
  let stale = 0;
  for (const f of oldPathFiles(root)) if (!SKIP.some((re) => re.test(f))) stale += 1;
  for (const fx of workerFixups) {
    const abs = join(root, fx.file);
    if (existsSync(abs) && readFileSync(abs, "utf8").includes(fx.from)) stale += 1;
  }
  return stale;
}

export const pendingWorker = (root, plan) =>
  Object.keys(plan.moves).filter((f) => existsSync(join(root, f))).length +
  staleWorkerReferences(root);

export function applyWorkerMoves(root, plan) {
  let n = 0;
  for (const [from, to] of Object.entries(plan.moves).sort(([a], [b]) => a.localeCompare(b))) {
    if (!existsSync(join(root, from))) continue;
    mkdirSync(join(root, dirname(to)), { recursive: true });
    git(root, "mv", from, to);
    n += 1;
  }
  return n;
}

/** Rewrites every live reference, then applies the fixups. Returns { changed, unmatched }. */
export function rewriteWorkerReferences(root) {
  const changed = [];
  const files = oldPathFiles(root);
  for (const f of files) {
    if (SKIP.some((re) => re.test(f))) continue;
    const abs = join(root, f);
    if (!existsSync(abs)) continue;
    const before = readFileSync(abs, "utf8");
    const after = mapWorkerText(before);
    if (after !== before) {
      writeFileSync(abs, after);
      changed.push(f);
    }
  }
  // inside the worker folder, prose names the package as worker/x.py: it is src/worker/x.py now
  for (const f of git(root, "ls-files", NEW)
    .split("\n")
    .filter((x) => x.endsWith(".md"))) {
    const abs = join(root, f);
    const before = readFileSync(abs, "utf8");
    const after = before.replace(/(?<![\w/.-])worker\/(?=[\w.]+)/g, "src/worker/");
    if (after !== before) {
      writeFileSync(abs, after);
      if (!changed.includes(f)) changed.push(f);
    }
  }
  const unmatched = [];
  for (const fx of workerFixups) {
    const abs = join(root, fx.file);
    if (!existsSync(abs)) {
      unmatched.push(`${fx.file}: missing`);
      continue;
    }
    const text = readFileSync(abs, "utf8");
    if (text.includes(fx.from)) {
      writeFileSync(abs, fx.all ? text.replaceAll(fx.from, fx.to) : text.replace(fx.from, fx.to));
      if (!changed.includes(fx.file)) changed.push(fx.file);
    } else if (!text.includes(fx.to)) unmatched.push(`${fx.file}: ${fx.note}`);
  }
  changed.unmatched = unmatched;
  return changed;
}
