// The git reads behind the docs review gate (lib/publish-gate.ts; CTO rulings 29 Nov 2026). Node only:
// scripts/check-publish.mjs, scripts/excused-gen.mjs, next.config.mjs and the tests import it; the
// Worker never does. Every read is a plain `git` call in the folder that holds the file, so a fixture
// repository in the tests answers exactly as the real one does.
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
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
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
 * Whether git proves `relPath` was live in production before `liveBefore`: the newest commit of
 * `ref` dated before that day holds the file at that same path. A missing ref, a shallow history
 * without that commit, or a page under another path proves nothing.
 */
export function provesLive(relPath, { cwd, ref, liveBefore }) {
  const commit = git(cwd, ["rev-list", "-1", `--before=${liveBefore}T00:00:00Z`, ref]);
  if (!commit) return false;
  return git(cwd, ["cat-file", "-e", `${commit}:${repoPath(relPath)}`]) !== undefined;
}

/**
 * The excused pages whose excuse still stands in `contentDir` (each page's last commit day on or
 * before its `excusedOn`). next.config.mjs hands the list to the build for the review-pending banner.
 */
export function standingExcuses(contentDir, list = readExcused().pages) {
  return list.flatMap((entry) => {
    const day = lastCommitDay(join(contentDir, entry.path));
    return day !== undefined && day <= entry.excusedOn ? [entry.path] : [];
  });
}
