// The git reads behind the docs review gate (lib/publish-gate.ts; CTO rulings 29 Nov 2026). Node only:
// scripts/check-publish.mjs, scripts/excused-gen.mjs, next.config.mjs and the tests import it; the
// Worker never does. Every read is a plain `git` call in a folder of the repository, so a fixture
// repository in the tests answers exactly as the real one does.
//
// An excuse is proved again from git every time the gate runs, never trusted from the list:
//
// - the list must be the ruling's own (`RULING`: the production ref and the day), so a hand-edited
//   `liveBefore` or `productionRef` excuses nothing;
// - the entry must be the one excused-gen writes (`excusedOn` the day before `liveBefore`);
// - the page's text now must be byte for byte the text main held at the newest commit of its
//   first-parent history that ENTERED main before `liveBefore` (the blob id, worked out here and
//   never stored).
//
// WHEN a commit entered main is never read from the commit's own dates (author and committer dates
// are whatever the committer typed; a backdated commit, a rebase and a fast-forward all carry an
// old one). It is read from main's first-parent history, which is in the order commits entered:
//
// - a commit's time is its date raised to the newest date before it on that history (a merge that
//   carries an old date, made after main moved on, still counts as when main moved on);
// - the commit that brought the page's present text in is trusted only when it is a merge commit
//   (made on main, so its date is the merge time), when a later merge commit on the history, still
//   before the ruling, vouches for it (it entered before that merge was made), or when it is the
//   repository's first commit. A plain commit nothing vouches for (a commit made straight on main,
//   or a branch fast-forwarded into it) has no merge time: it does not prove what production held.
//
// What stays trusted is the merge commit's own date: main takes changes through merges GitHub makes
// (a protected branch), so that date is the merge time.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** The ruling the gate enforces (CTO, 29 Nov 2026): the list may not say anything else. */
export const RULING = Object.freeze({ productionRef: "main", liveBefore: "2026-11-29" });

/** `git <args>` in `cwd`; its output trimmed, or undefined when git refuses (not a repository …). */
function git(cwd, args) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const OBJECT_ID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** The day before `day` (YYYY-MM-DD, UTC). */
export function dayBefore(day) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** The excused list (lib/publish-excused.json), read as data. */
export function readExcused(file = join(import.meta.dirname, "publish-excused.json")) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The repository-relative path of a page under apps/academorix/docs/src/content/docs. */
export function repoPath(relPath) {
  return `apps/academorix/docs/src/content/docs/${relPath.replaceAll("\\", "/").replace(/^\/+/, "")}`;
}

/**
 * The first-parent history of `ref`, oldest first: `{ id, parents, at }` per commit, `at` being the
 * commit time raised to the newest one before it (seconds). Undefined when `ref` is not a commit.
 */
function firstParentHistory(cwd, ref) {
  const out = git(cwd, [
    "log",
    "--first-parent",
    "--reverse",
    "--format=%H %ct %P",
    "--end-of-options",
    ref,
    "--",
  ]);
  if (!out) return undefined;
  let newest = 0;
  const history = [];
  for (const line of out.split("\n")) {
    const [id, time, ...rest] = line.split(" ");
    const parents = rest.filter((p) => p !== "");
    if (!OBJECT_ID.test(id) || !/^\d+$/.test(time)) return undefined;
    newest = Math.max(newest, Number(time));
    history.push({ id, parents, at: newest });
  }
  return history;
}

/**
 * The blob id of `relPath` as the production ref held it when it entered before `liveBefore`, or
 * undefined when git cannot prove it: a missing ref, a page under another path, a shallow history,
 * or text whose entering commit nothing vouches for (see the top of this file). First parent only:
 * a branch's own commits, whatever their dates, are never taken for what production held.
 */
export function liveBlob(relPath, { cwd, ref, liveBefore }) {
  if (typeof ref !== "string" || typeof liveBefore !== "string" || !DAY.test(liveBefore))
    return undefined;
  const history = firstParentHistory(cwd, ref);
  if (!history) return undefined;
  const boundary = Date.parse(`${liveBefore}T00:00:00Z`) / 1000;
  // The history is in the order commits entered, and `at` never goes down: before the ruling is a prefix.
  let live = -1;
  while (live + 1 < history.length && history[live + 1].at < boundary) live++;
  if (live < 0) return undefined;
  const path = repoPath(relPath);
  const blob = git(cwd, ["rev-parse", "--verify", "--quiet", `${history[live].id}:${path}`]);
  if (!blob || !OBJECT_ID.test(blob)) return undefined;
  // The commit that brought this text in: the newest on the first-parent history that changed the page.
  const changed = git(cwd, [
    "rev-list",
    "-1",
    "--first-parent",
    history[live].id,
    "--",
    `:(top)${path}`,
  ]);
  const entered = history.findIndex((c) => c.id === changed);
  if (entered < 0 || entered > live) return undefined;
  const root =
    history[entered].parents.length === 0 &&
    git(cwd, ["rev-parse", "--is-shallow-repository"]) === "false";
  const merge = history[entered].parents.length > 1;
  const vouched = history.slice(entered + 1, live + 1).some((c) => c.parents.length > 1);
  return root || merge || vouched ? blob : undefined;
}

/** Whether git proves `relPath` was live in production before `liveBefore` (see liveBlob). */
export function provesLive(relPath, opts) {
  return liveBlob(relPath, opts) !== undefined;
}

/** The blob id of the file's text as it is now (`git hash-object`), or undefined when it is gone. */
export function fileBlob(absolutePath) {
  if (!existsSync(absolutePath)) return undefined;
  const blob = git(dirname(absolutePath), ["hash-object", "--", basename(absolutePath)]);
  return blob && OBJECT_ID.test(blob) ? blob : undefined;
}

/**
 * Whether an excuse stands, proved again from git: the list is the ruling's (`productionRef` and
 * `liveBefore` as `RULING` has them), the entry's `excusedOn` is the day before `liveBefore` (what
 * excused-gen writes), and the page's text now is the text production held when it entered before
 * `liveBefore` (see liveBlob; an edit that is not committed yet is a different text). `contentDir`
 * is content/docs (or a fixture's); the settings default to the list's own (`{ productionRef,
 * liveBefore }`, the keys publish-excused.json carries).
 */
export function excuseStands(contentDir, entry, settings = readExcused()) {
  if (!entry || typeof entry.path !== "string" || typeof entry.excusedOn !== "string") return false;
  const { productionRef, liveBefore } = settings ?? {};
  if (productionRef !== RULING.productionRef || liveBefore !== RULING.liveBefore) return false;
  if (!DAY.test(entry.excusedOn) || entry.excusedOn !== dayBefore(liveBefore)) return false;
  const live = liveBlob(entry.path, { cwd: contentDir, ref: productionRef, liveBefore });
  return live !== undefined && fileBlob(join(contentDir, entry.path)) === live;
}

/**
 * The excused pages whose excuse still stands in `contentDir`. next.config.mjs hands the list to
 * the build for the review-pending banner.
 */
export function standingExcuses(contentDir, list = readExcused().pages, settings = readExcused()) {
  return list.flatMap((entry) => (excuseStands(contentDir, entry, settings) ? [entry.path] : []));
}
