// The git reads behind the docs review gate (lib/publish-gate.ts; CTO rulings 29 Nov 2026). Node only:
// scripts/check-publish.mjs, scripts/excused-gen.mjs, next.config.mjs and the tests import it; the
// Worker never does. Every read is a plain `git` call in a folder of the repository, so a fixture
// repository in the tests answers exactly as the real one does.
//
// An excuse is proved again from git every time the gate runs, never trusted from the list: the
// entry must be the one excused-gen writes (`excusedOn` the day before `liveBefore`), the page's
// text now must be byte for byte the text the production ref held at its newest first-parent
// commit before `liveBefore` (its blob id, worked out here and never stored), and its last commit
// day must be on or before `excusedOn`. So an edit fails whatever date its commit carries, an edit
// merged into main from a branch cut before the ruling fails, and an entry added by hand for a page
// main never held fails.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** `git <args>` in `cwd`; its output trimmed, or undefined when git refuses (not a repository …). */
function git(cwd, args) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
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

/**
 * The day of the last commit that touched `absolutePath` at that path (`git log -1 --format=%cs`),
 * or undefined when the file is gone, git has none, or the file has changes not committed yet (a change is a
 * change: the excuse does not survive it). The page's own `updated` field is never read.
 */
export function lastCommitDay(absolutePath) {
  if (!existsSync(absolutePath)) return undefined;
  const cwd = dirname(absolutePath);
  const file = basename(absolutePath);
  const dirty = git(cwd, ["status", "--porcelain", "--", file]);
  if (dirty === undefined || dirty !== "") return undefined;
  const day = git(cwd, ["log", "-1", "--format=%cs", "--", file]);
  return day && DAY.test(day) ? day : undefined;
}

/** The excused list (lib/publish-excused.json), read as data. */
export function readExcused(file = join(import.meta.dirname, "publish-excused.json")) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The repository-relative path of a page under apps/docs/content/docs. */
export function repoPath(relPath) {
  return `apps/docs/content/docs/${relPath.replaceAll("\\", "/").replace(/^\/+/, "")}`;
}

/**
 * The blob id of `relPath` in the production ref's newest first-parent commit dated before
 * `liveBefore`, or undefined when that commit does not hold the file at that path (a missing ref, a
 * shallow history without that commit, a page under another path). First parent only: a branch's
 * own commits, whatever their dates, are never taken for what production held.
 */
export function liveBlob(relPath, { cwd, ref, liveBefore }) {
  if (typeof ref !== "string" || typeof liveBefore !== "string" || !DAY.test(liveBefore))
    return undefined;
  const commit = git(cwd, [
    "rev-list",
    "-1",
    "--first-parent",
    `--before=${liveBefore}T00:00:00Z`,
    ref,
    "--",
  ]);
  if (!commit || !OBJECT_ID.test(commit)) return undefined;
  const blob = git(cwd, ["rev-parse", "--verify", "--quiet", `${commit}:${repoPath(relPath)}`]);
  return blob && OBJECT_ID.test(blob) ? blob : undefined;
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
 * Whether an excuse stands, proved again from git: the entry's `excusedOn` is the day before
 * `liveBefore` (what excused-gen writes), the page's text now is the text production held before
 * `liveBefore`, and its last commit day is on or before `excusedOn` (no uncommitted change either).
 * `contentDir` is content/docs (or a fixture's); `ref` and `liveBefore` default to the list's own.
 */
export function excuseStands(contentDir, entry, { ref, liveBefore } = readExcused()) {
  if (!entry || typeof entry.path !== "string" || typeof entry.excusedOn !== "string") return false;
  if (!DAY.test(entry.excusedOn) || typeof liveBefore !== "string" || !DAY.test(liveBefore))
    return false;
  if (entry.excusedOn !== dayBefore(liveBefore)) return false;
  const absolutePath = join(contentDir, entry.path);
  const live = liveBlob(entry.path, { cwd: contentDir, ref, liveBefore });
  if (live === undefined || fileBlob(absolutePath) !== live) return false;
  const day = lastCommitDay(absolutePath);
  return day !== undefined && day <= entry.excusedOn;
}

/**
 * The excused pages whose excuse still stands in `contentDir`. next.config.mjs hands the list to
 * the build for the review-pending banner.
 */
export function standingExcuses(contentDir, list = readExcused().pages, opts = readExcused()) {
  return list.flatMap((entry) => (excuseStands(contentDir, entry, opts) ? [entry.path] : []));
}
