// A throwaway git repository laid out like this one (apps/academorix/docs/src/content/docs/…), for the tests of the
// publish gate (frontmatter.test.mjs, publish-gate.test.mjs). Never the real repository's history.
// `git(args, day)` and `commit(message, day)` date the command as `day` (author and committer, noon UTC).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export function fixtureRepo() {
  const root = mkdtempSync(join(tmpdir(), "help-excused-"));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const git = (args, day) => {
    const when = day
      ? { GIT_AUTHOR_DATE: `${day}T12:00:00Z`, GIT_COMMITTER_DATE: `${day}T12:00:00Z` }
      : {};
    const r = spawnSync("git", args, { cwd: root, encoding: "utf8", env: { ...env, ...when } });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git(["init", "-q", "-b", "main"]);
  const docs = join(root, "apps", "academorix", "docs", "src", "content", "docs");
  const write = (rel, text) => {
    mkdirSync(dirname(join(docs, rel)), { recursive: true });
    writeFileSync(join(docs, rel), text);
  };
  const commit = (message, day) => {
    git(["add", "-A"]);
    git(["commit", "-q", "--no-gpg-sign", "-m", message], day);
  };
  /** A branch cut from the current commit, one edit committed on it as `day`, back on `back`. */
  const branchEdit = (branch, rel, text, day, back = "main") => {
    git(["checkout", "-q", "-b", branch]);
    write(rel, text);
    commit(`edit on ${branch}`, day);
    git(["checkout", "-q", back]);
  };
  /** A merge commit of `branch` into the current branch, made as `day`. */
  const merge = (branch, day) =>
    git(["merge", "-q", "--no-ff", "--no-gpg-sign", "-m", `merge ${branch}`, branch], day);
  return { root, content: docs, git, write, commit, branchEdit, merge };
}
