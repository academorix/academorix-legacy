import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * replay-conversion.mjs on a throwaway repository: `--check` sees a committed change of another lane in a file
 * the conversion also touches (it did not: "would apply" and then a conflict), and a failed `--write` leaves the
 * service folder exactly as HEAD has it (it did not: unmerged files stayed). The tool runs from a copy placed in
 * the scratch repo so its `root` is that repo; gen-service.mjs is absent there, which only matters after a replay.
 */

const tool = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../src/core/scripts/codemod/codemods/replay-conversion.script.mjs",
);

function sh(cwd, cmd, args) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
const git = (cwd, ...a) => sh(cwd, "git", a);

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "replay-test-"));
  const dest = join(dir, "packages/academorix/cli/src/core/scripts/codemod/codemods");
  mkdirSync(dest, { recursive: true });
  copyFileSync(tool, join(dest, "replay-conversion.script.mjs"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.test");
  git(dir, "config", "user.name", "t");
  git(dir, "config", "commit.gpgsign", "false");
  const put = (p, text) => {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  };
  put("services/a/b/api.ts", "one\ntwo\nthree\n");
  put("services/c/d/api.ts", "alpha\nbeta\ngamma\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
  const base = git(dir, "rev-parse", "HEAD").out.trim();
  git(dir, "checkout", "-qb", "conv");
  put("services/a/b/api.ts", "one\nCONVERTED\nthree\n");
  put("services/a/b/service.declaration.ts", "export {};\n");
  put("services/c/d/api.ts", "alpha\nbeta\nCONVERTED\n");
  put("services/c/d/service.declaration.ts", "export {};\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "convert");
  git(dir, "checkout", "-q", "main");
  // another lane changed the same line of a/b on main
  put("services/a/b/api.ts", "one\nOTHER\nthree\n");
  git(dir, "commit", "-qam", "other lane");
  return {
    dir,
    base,
    replay: (...a) => sh(dir, "node", [join(dest, "replay-conversion.script.mjs"), ...a]),
  };
}

test("--check names a service whose hand-written part conflicts with a committed change, and the other one still applies", () => {
  const s = scratch();
  try {
    const r = s.replay("--check", "--from", "conv", "--since", s.base);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /1 would apply, 1 need a hand merge/);
    assert.match(r.out, /a\/b: the hand-written part would not apply/);
    // nothing was touched: not the working tree, not the index
    assert.equal(git(s.dir, "status", "--porcelain").out.trim(), "");
    assert.equal(readFileSync(join(s.dir, "services/a/b/api.ts"), "utf8"), "one\nOTHER\nthree\n");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("a failed --write leaves the conflicting service exactly as HEAD has it (nothing staged, nothing unmerged)", () => {
  const s = scratch();
  try {
    const r = s.replay("--write", "--from", "conv", "--since", s.base, "a/b");
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /1 need a hand merge/);
    assert.equal(git(s.dir, "status", "--porcelain", "--", "services/a/b").out.trim(), "");
    assert.equal(readFileSync(join(s.dir, "services/a/b/api.ts"), "utf8"), "one\nOTHER\nthree\n");
    assert.equal(git(s.dir, "ls-files", "-u").out.trim(), "");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("a service id that is not area/name is refused before any path or file name is built", () => {
  const s = scratch();
  try {
    for (const bad of ["a/../../../zz", "../x/y", "a", "a/b/c", "A/B"]) {
      const r = s.replay("--export", "--from", "conv", "--since", s.base, bad);
      assert.equal(r.status, 2, `${bad}: ${r.out}`);
      assert.match(r.out, /not a service id/);
    }
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});
