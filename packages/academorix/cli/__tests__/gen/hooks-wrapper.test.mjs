// node --test packages/academorix/cli/__tests__/gen/hooks-wrapper.test.mjs  (pnpm hooks:test, also in pnpm ci:scripts:test)
//
// CTO hook ruling 28 Nov (ACA-2654): a missing lefthook must REFUSE the commit. lefthook's stock wrapper printed
// "Can't find lefthook in PATH" and exited 0, so every check (the secret scan among them) was skipped. Here the real
// installer (packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs install --root) writes its wrappers into a temp repository that carries this
// repository's lefthook.yml and .gitleaks.toml, and real commits are tried:
//   - no lefthook in reach: a planted secret is refused by the wrapper itself, nothing is committed;
//   - lefthook in reach (PATH, LEFTHOOK_BIN, the current worktree's node_modules/.bin): gitleaks refuses the secret;
//   - a clean file: the commit lands, and `lefthook run` leaves the wrapper as written (no_auto_install);
//   - a commit from a second worktree whose lefthook.yml lacks no_auto_install (the one of ca3a0667d3): the wrapper
//     runs `lefthook run --no-auto-install`, so the shared hooks stay byte for byte, and the token is still refused;
//   - hooks:check fails on a hook baked into another worktree, at a binary that is gone, or edited after the marker;
//   - r4 (the r3 verifier's probes): an inline `gitleaks:allow` on the staged line and a `-diff` path in .gitattributes
//     no longer hide a token from the hook; LEFTHOOK_CONFIG set, a lefthook-local file (yml, .yml, .config/, json ...)
//     or no lefthook.yml in the worktree refuses every commit, and hooks:check fails on the local file; a declared hook
//     that is not executable (git skips it and the token lands) fails hooks:check.
//   - r5 (the r4 verifier's probes): a lefthook.yml that differs from HEAD (unstaged or staged) or hides an edit behind
//     skip-worktree / assume-unchanged refuses every commit, and hooks:check fails on it; the hook reads HEAD's
//     .gitleaks.toml and .gitleaksignore (a worktree edit or fingerprint hides nothing); info/grafts (git's hint), a
//     global color.ui=always, a repository color.diff=always, `git -c color.ui=always`, a textconv through
//     core.attributesFile, core.bigFileThreshold=1 with -diff, and diff.external no longer let a token land.
// It also asserts the docs say LEFTHOOK_EXCLUDE, LEFTHOOK_BIN and LEFTHOOK_CONFIG are owner-only, like LEFTHOOK=0, and
// name the gaps of gitleaks (binary files, author / committer names, file paths).
//
// No token-shaped literal sits in this file: the planted secret is generated at run time. Needs the workspace install
// (lefthook's binary) and gitleaks (mise.toml pin); both are found, never skipped.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { WRAPPER_MARKER, wrapperScript } from "../../src/core/scripts/hooks/git-hooks.script.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const installer = join(
  repoRoot,
  "packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs",
);

/** lefthook's native binary from the workspace install (the way lefthook's own bin/index.js finds it). */
function lefthookBinary() {
  const path = createRequire(import.meta.url)("lefthook/get-exe.js").getExePath();
  assert.ok(existsSync(path), `lefthook binary at ${path}: run pnpm install`);
  return path;
}

/** The real gitleaks binary (not mise's shim, which needs this repository's mise.toml in the working folder). */
function gitleaksBinary() {
  const viaMise = spawnSync("mise", ["which", "gitleaks"], { cwd: repoRoot, encoding: "utf8" });
  if (viaMise.status === 0 && existsSync(viaMise.stdout.trim())) return viaMise.stdout.trim();
  const onPath = spawnSync("sh", ["-c", "command -v gitleaks"], { encoding: "utf8" });
  assert.equal(onPath.status, 0, "gitleaks is needed: mise install (pinned in mise.toml)");
  return realpathSync(onPath.stdout.trim());
}

const LEFTHOOK = lefthookBinary();
const GITLEAKS = gitleaksBinary();
const BASE_PATH = "/usr/bin:/bin";

/** A GitHub personal access token shape (gitleaks rule github-pat), random, made here and never written to the repo. */
function plantedToken() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const body = [...randomBytes(36)].map((b) => alphabet[b % alphabet.length]).join("");
  return `${["gh", "p_"].join("")}${body}`;
}

const work = mkdtempSync(join(tmpdir(), "hooks-wrapper-"));
after(() => rmSync(work, { recursive: true, force: true }));
let n = 0;

function exe(path, text) {
  writeFileSync(path, text);
  chmodSync(path, 0o755);
}

/**
 * A temp repository with this repository's lefthook.yml and .gitleaks.toml committed, the installer's wrappers in its
 * hooks folder, and a bin folder for the tools a case puts in reach (gitleaks and a commitlint stub always; lefthook
 * only when asked). PATH is that bin folder plus /usr/bin:/bin, which hold neither lefthook nor mise (asserted).
 */
function fixture({ lefthookOnPath = false } = {}) {
  const dir = join(work, String(n++));
  const repo = join(dir, "repo");
  const bin = join(dir, "bin");
  mkdirSync(repo, { recursive: true });
  mkdirSync(bin, { recursive: true });
  symlinkSync(GITLEAKS, join(bin, "gitleaks"));
  exe(
    join(bin, "commitlint"),
    `#!/bin/sh\nprintf '%s\\n' "$@" > "${join(dir, "commitlint.argv")}"\nexit 0\n`,
  );
  if (lefthookOnPath) symlinkSync(LEFTHOOK, join(bin, "lefthook"));
  const env = {
    PATH: `${bin}:${BASE_PATH}`,
    HOME: dir,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.test",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.test",
  };
  const run = (cwd, cmd, args, extra = {}) => {
    const r = spawnSync(cmd, args, { cwd, env: { ...env, ...extra }, encoding: "utf8" });
    assert.equal(r.error, undefined, String(r.error));
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const git = (cwd, ...args) => {
    const r = run(cwd, "git", args);
    assert.equal(r.code, 0, `git ${args.join(" ")}: ${r.out}`);
    return r.out.trim();
  };
  git(repo, "init", "-q", "-b", "main");
  copyFileSync(join(repoRoot, "lefthook.yml"), join(repo, "lefthook.yml"));
  copyFileSync(join(repoRoot, ".gitleaks.toml"), join(repo, ".gitleaks.toml"));
  writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
  git(repo, "add", "lefthook.yml", ".gitleaks.toml", ".gitignore");
  git(repo, "commit", "-q", "-m", "chore: fixture"); // before the wrappers: no hook runs here
  const installed = spawnSync(process.execPath, [installer, "install", "--root", repo], {
    cwd: repo,
    env: { ...env, PATH: `${dirname(process.execPath)}:${env.PATH}` },
    encoding: "utf8",
  });
  assert.equal(installed.status, 0, installed.stdout + installed.stderr);
  for (const tool of ["lefthook", "mise"]) {
    const found = run(repo, "sh", ["-c", `command -v ${tool}`]);
    if (tool === "lefthook" && lefthookOnPath) assert.equal(found.code, 0, found.out);
    else assert.notEqual(found.code, 0, `${tool} must be out of reach here: ${found.out}`);
  }
  const head = (cwd = repo) => git(cwd, "rev-parse", "HEAD");
  /** Stage `text` at `path` and try `git commit` with the hooks on; returns the result and whether HEAD moved. */
  const commit = (path, text, extra = {}, cwd = repo) => {
    const before = head(cwd);
    writeFileSync(join(cwd, path), text);
    git(cwd, "add", path);
    const r = run(cwd, "git", ["commit", "-q", "-m", `test: add ${path}`], extra);
    return { ...r, landed: head(cwd) !== before };
  };
  const hooksDir = join(repo, git(repo, "rev-parse", "--git-path", "hooks"));
  return { dir, repo, bin, env, run, git, head, commit, hooksDir };
}

const secretFile = () => `deploy_token = "${plantedToken()}"\n`;

test("the installer writes the fail-closed wrapper for every hook lefthook.yml declares", () => {
  const f = fixture();
  for (const hook of ["pre-commit", "commit-msg"]) {
    assert.equal(readFileSync(join(f.hooksDir, hook), "utf8"), wrapperScript(hook), hook);
  }
});

test("no lefthook in reach: a planted secret is refused by the wrapper and nothing is committed", () => {
  const f = fixture();
  const r = f.commit("notes.txt", secretFile());
  assert.notEqual(r.code, 0, r.out);
  assert.equal(r.landed, false, "nothing committed");
  assert.match(r.out, /lefthook not found/);
  assert.match(r.out, /pnpm install --frozen-lockfile --offline/);
  assert.match(r.out, /mise install/);
  assert.match(r.out, /LEFTHOOK_BIN/);
  // A clean file is refused too: no check can run, so nothing may land.
  const clean = f.commit("clean.txt", "nothing to see\n");
  assert.notEqual(clean.code, 0, clean.out);
  assert.equal(clean.landed, false);
});

test("lefthook on PATH: gitleaks refuses the planted secret; a clean file lands and the wrapper stays", () => {
  const f = fixture({ lefthookOnPath: true });
  const leak = f.commit("notes.txt", secretFile());
  assert.notEqual(leak.code, 0, leak.out);
  assert.equal(leak.landed, false, "the secret is not committed");
  assert.match(leak.out, /a staged line looks like a secret/);
  f.git(f.repo, "reset", "-q", "HEAD", "notes.txt");
  rmSync(join(f.repo, "notes.txt"));
  const clean = f.commit("clean.txt", "nothing to see\n");
  assert.equal(clean.code, 0, clean.out);
  assert.equal(clean.landed, true);
  assert.match(
    readFileSync(join(f.dir, "commitlint.argv"), "utf8"),
    /--edit/,
    "commit-msg ran commitlint",
  );
  // --no-auto-install in the wrapper (and lefthook.yml's no_auto_install): `lefthook run` never puts its fail-open
  // template back.
  for (const hook of ["pre-commit", "commit-msg"]) {
    assert.equal(readFileSync(join(f.hooksDir, hook), "utf8"), wrapperScript(hook), hook);
  }
});

test("a commit from a worktree whose lefthook.yml lacks no_auto_install leaves the shared wrappers byte for byte", () => {
  const f = fixture({ lefthookOnPath: true });
  // lefthook.yml as of ca3a0667d3: this one without no_auto_install (the rest differs in comments only).
  const withoutGuard = readFileSync(join(repoRoot, "lefthook.yml"), "utf8")
    .split("\n")
    .filter((line) => !line.startsWith("no_auto_install:"))
    .join("\n");
  assert.doesNotMatch(withoutGuard, /^no_auto_install:/m);
  const old = join(f.dir, "old");
  f.git(f.repo, "worktree", "add", "-q", "-b", "old", old);
  const hookFiles = () =>
    readdirSync(f.hooksDir)
      .filter((name) => !name.endsWith(".sample"))
      .sort();
  const shared = () =>
    Object.fromEntries(
      hookFiles().map((name) => [name, readFileSync(join(f.hooksDir, name), "utf8")]),
    );
  const before = shared();
  assert.deepEqual(before, {
    "commit-msg": wrapperScript("commit-msg"),
    "pre-commit": wrapperScript("pre-commit"),
  });

  // A change to lefthook.yml is the owner's: with the hooks on it is refused (it differs from HEAD) ...
  const edit = f.commit("lefthook.yml", withoutGuard, {}, old);
  assert.notEqual(edit.code, 0, edit.out);
  assert.equal(edit.landed, false);
  assert.match(edit.out, /lefthook\.yml is not exactly HEAD's/);
  // ... so the old lefthook.yml lands the owner's way (LEFTHOOK=0), and the worktree then commits with it.
  const owner = f.run(old, "git", ["commit", "-q", "-m", "test: the old lefthook.yml"], {
    LEFTHOOK: "0",
  });
  assert.equal(owner.code, 0, owner.out);
  const clean = f.commit("clean.txt", "nothing to see\n", {}, old);
  assert.equal(clean.code, 0, clean.out);
  assert.equal(clean.landed, true, "the clean commit lands");
  assert.deepEqual(shared(), before, "lefthook did not rewrite or add a shared hook");

  const leak = f.commit("notes.txt", secretFile(), {}, old);
  assert.notEqual(leak.code, 0, leak.out);
  assert.equal(leak.landed, false, "the token is still refused");
  assert.match(leak.out, /a staged line looks like a secret/);
  assert.deepEqual(shared(), before, "still byte for byte after the refused commit");
});

test("LEFTHOOK_BIN comes first; a LEFTHOOK_BIN that is not there refuses the commit", () => {
  const f = fixture();
  const leak = f.commit("notes.txt", secretFile(), { LEFTHOOK_BIN: LEFTHOOK });
  assert.notEqual(leak.code, 0, leak.out);
  assert.equal(leak.landed, false);
  assert.match(leak.out, /a staged line looks like a secret/);
  f.git(f.repo, "reset", "-q", "HEAD", "notes.txt");
  rmSync(join(f.repo, "notes.txt"));
  const missing = f.commit("clean.txt", "nothing to see\n", {
    LEFTHOOK_BIN: join(f.dir, "no-such-lefthook"),
  });
  assert.notEqual(missing.code, 0, missing.out);
  assert.equal(missing.landed, false);
  const clean = f.run(f.repo, "git", ["commit", "-q", "-m", "test: add clean.txt"], {
    LEFTHOOK_BIN: LEFTHOOK,
  });
  assert.equal(clean.code, 0, clean.out);
});

test("the current worktree's node_modules/.bin/lefthook is used, never another worktree's", () => {
  const f = fixture();
  const other = join(f.dir, "other");
  f.git(f.repo, "worktree", "add", "-q", "-b", "other", other);
  const record = join(f.dir, "which-lefthook.txt");
  for (const [name, top] of [
    ["main", f.repo],
    ["other", other],
  ]) {
    mkdirSync(join(top, "node_modules/.bin"), { recursive: true });
    exe(
      join(top, "node_modules/.bin/lefthook"),
      `#!/bin/sh\necho ${name} >> "${record}"\nexec "${LEFTHOOK}" "$@"\n`,
    );
  }
  const inOther = f.commit("clean.txt", "nothing to see\n", {}, other);
  assert.equal(inOther.code, 0, inOther.out);
  assert.deepEqual(
    [...new Set(readFileSync(record, "utf8").trim().split("\n"))],
    ["other"],
    "a commit in the other worktree runs that worktree's lefthook",
  );
  rmSync(record);
  const leak = f.commit("notes.txt", secretFile());
  assert.notEqual(leak.code, 0, leak.out);
  assert.equal(leak.landed, false);
  assert.match(leak.out, /a staged line looks like a secret/);
  assert.deepEqual([...new Set(readFileSync(record, "utf8").trim().split("\n"))], ["main"]);
});

test("LEFTHOOK=0 stays the owner-only bypass", () => {
  const f = fixture();
  const r = f.commit("clean.txt", "nothing to see\n", { LEFTHOOK: "0" });
  assert.equal(r.code, 0, r.out);
  assert.equal(r.landed, true);
});

/** lefthook 2.2.2's stock hook, trimmed: a baked binary, then the fail-open end. */
function stockHook(hook, baked) {
  return `#!/bin/sh
call_lefthook()
{
  if test -n "$LEFTHOOK_BIN"
  then
    "$LEFTHOOK_BIN" "$@"
  elif ${baked} -h >/dev/null 2>&1
  then
    ${baked} "$@"
  else
    echo "Can't find lefthook in PATH"
  fi
}

call_lefthook run "${hook}" "$@"
`;
}

test("hooks:check fails on a hook baked into another worktree or at a missing binary, passes on the wrapper", () => {
  const f = fixture();
  const check = () =>
    spawnSync(process.execPath, [installer, "check", "--root", f.repo], {
      cwd: f.repo,
      env: { ...f.env, LEFTHOOK_BIN: LEFTHOOK },
      encoding: "utf8",
    });
  let r = check();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /hooks: ok/);

  const elsewhere = join(f.dir, "other-worktree/node_modules/.bin/lefthook");
  mkdirSync(dirname(elsewhere), { recursive: true });
  exe(elsewhere, `#!/bin/sh\nexec "${LEFTHOOK}" "$@"\n`);
  exe(join(f.hooksDir, "pre-commit"), stockHook("pre-commit", elsewhere));
  r = check();
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /FAIL: pre-commit points into another worktree/);

  exe(join(f.hooksDir, "pre-commit"), stockHook("pre-commit", join(f.dir, "gone/bin/lefthook")));
  r = check();
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /FAIL: pre-commit points at a lefthook that is gone/);

  // The wrapper with one line added after the marker (an exit 0 would skip every check) is not the wrapper.
  exe(
    join(f.hooksDir, "pre-commit"),
    wrapperScript("pre-commit").replace(WRAPPER_MARKER, `${WRAPPER_MARKER}\nexit 0`),
  );
  r = check();
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /FAIL: pre-commit is not exactly the fail-closed wrapper/);

  // commit-msg's wrapper installed as pre-commit runs commit-msg's checks only.
  exe(join(f.hooksDir, "pre-commit"), wrapperScript("commit-msg"));
  r = check();
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /FAIL: pre-commit is not exactly the fail-closed wrapper/);

  const reinstall = spawnSync(process.execPath, [installer, "install", "--root", f.repo], {
    cwd: f.repo,
    env: f.env,
    encoding: "utf8",
  });
  assert.equal(reinstall.status, 0, reinstall.stdout);
  assert.equal(readFileSync(join(f.hooksDir, "pre-commit"), "utf8"), wrapperScript("pre-commit"));
  r = check();
  assert.equal(r.status, 0, r.stdout);
});

test("an inline gitleaks:allow on the staged line no longer hides the token (--ignore-gitleaks-allow)", () => {
  const f = fixture({ lefthookOnPath: true });
  const r = f.commit("notes.txt", `deploy_token = "${plantedToken()}" # gitleaks:allow\n`);
  assert.notEqual(r.code, 0, r.out);
  assert.equal(r.landed, false, "the token is not committed");
  assert.match(r.out, /a staged line looks like a secret/);
});

test("a -diff path in the tracked .gitattributes no longer hides a staged token (GIT_ATTR_SOURCE)", () => {
  const f = fixture({ lefthookOnPath: true });
  const attrs = f.commit(".gitattributes", "secret.lock linguist-generated -diff\n");
  assert.equal(attrs.code, 0, attrs.out);
  assert.equal(
    f.git(f.repo, "check-attr", "diff", "--", "secret.lock"),
    "secret.lock: diff: unset",
    "git treats the path as binary for diffs",
  );
  const r = f.commit("secret.lock", `{"k": "${plantedToken()}"}\n`);
  assert.notEqual(r.code, 0, r.out);
  assert.equal(r.landed, false, "the token is not committed");
  assert.match(r.out, /a staged line looks like a secret/);
});

test("LEFTHOOK_CONFIG set refuses every commit, even one pointing at a config that skips nothing", () => {
  const f = fixture({ lefthookOnPath: true });
  const skips = join(f.dir, "skips.yml");
  writeFileSync(skips, "pre-commit:\n  skip: true\n");
  const leak = f.commit("notes.txt", secretFile(), { LEFTHOOK_CONFIG: skips });
  assert.notEqual(leak.code, 0, leak.out);
  assert.equal(leak.landed, false, "nothing committed");
  assert.match(leak.out, /LEFTHOOK_CONFIG is set/);
  assert.match(leak.out, /owner-only/);
  f.git(f.repo, "reset", "-q", "HEAD", "notes.txt");
  rmSync(join(f.repo, "notes.txt"));
  const clean = f.commit("clean.txt", "nothing to see\n", {
    LEFTHOOK_CONFIG: join(f.repo, "lefthook.yml"),
  });
  assert.notEqual(clean.code, 0, clean.out);
  assert.equal(clean.landed, false);
  const check = spawnSync(process.execPath, [installer, "check", "--root", f.repo], {
    cwd: f.repo,
    env: { ...f.env, LEFTHOOK_CONFIG: skips },
    encoding: "utf8",
  });
  assert.equal(check.status, 1, check.stdout);
  assert.match(check.stdout, /FAIL: LEFTHOOK_CONFIG is set/);
});

test("a lefthook-local file (or any lefthook config beside lefthook.yml) refuses every commit; hooks:check fails on it", () => {
  const f = fixture({ lefthookOnPath: true });
  const check = () =>
    spawnSync(process.execPath, [installer, "check", "--root", f.repo], {
      cwd: f.repo,
      env: f.env,
      encoding: "utf8",
    });
  assert.equal(check().status, 0, check().stdout);
  for (const [path, text] of [
    ["lefthook-local.yml", "pre-commit:\n  skip: true\n"],
    [".lefthook-local.yml", "pre-commit:\n  jobs:\n    - name: gitleaks\n      skip: true\n"],
    [".config/lefthook-local.toml", "[pre-commit]\nskip = true\n"],
    ["lefthook-local.json", '{"pre-commit": {"skip": true}}\n'],
    [".lefthook.yml", "pre-commit:\n  skip: true\n"],
  ]) {
    mkdirSync(dirname(join(f.repo, path)), { recursive: true });
    writeFileSync(join(f.repo, path), text);
    const leak = f.commit("notes.txt", secretFile());
    assert.notEqual(leak.code, 0, `${path}: ${leak.out}`);
    assert.equal(leak.landed, false, `${path}: nothing committed`);
    assert.match(leak.out, /is a lefthook config beside lefthook\.yml/, path);
    assert.ok(leak.out.includes(join(f.repo, path)), `${path} is named`);
    f.git(f.repo, "reset", "-q", "HEAD", "notes.txt");
    rmSync(join(f.repo, "notes.txt"));
    const r = check();
    assert.equal(r.status, 1, `${path}: ${r.stdout}`);
    assert.ok(
      r.stdout.includes(`FAIL: ${path} is a lefthook config beside lefthook.yml`),
      r.stdout,
    );
    rmSync(join(f.repo, path));
  }
  assert.equal(check().status, 0, check().stdout);
  const clean = f.commit("clean.txt", "nothing to see\n");
  assert.equal(clean.code, 0, clean.out);
  assert.equal(clean.landed, true, "with the local file gone, a clean commit lands");
});

test("a worktree without lefthook.yml refuses every commit", () => {
  const f = fixture({ lefthookOnPath: true });
  rmSync(join(f.repo, "lefthook.yml"));
  const r = f.commit("clean.txt", "nothing to see\n");
  assert.notEqual(r.code, 0, r.out);
  assert.equal(r.landed, false);
  assert.match(r.out, /no lefthook\.yml at the top of this worktree/);
});

test("a declared hook that is not executable fails hooks:check (git skips it, so a token would land)", () => {
  const f = fixture({ lefthookOnPath: true });
  const check = () =>
    spawnSync(process.execPath, [installer, "check", "--root", f.repo], {
      cwd: f.repo,
      env: f.env,
      encoding: "utf8",
    });
  assert.equal(check().status, 0, check().stdout);
  chmodSync(join(f.hooksDir, "pre-commit"), 0o644);
  const r = check();
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /FAIL: pre-commit is not executable/);
  // Why it must fail: git runs no pre-commit at all, so the token lands.
  const leak = f.commit("notes.txt", secretFile());
  assert.equal(leak.code, 0, leak.out);
  assert.equal(leak.landed, true, "git skipped the non-executable hook");
  const reinstall = spawnSync(process.execPath, [installer, "install", "--root", f.repo], {
    cwd: f.repo,
    env: f.env,
    encoding: "utf8",
  });
  assert.equal(reinstall.status, 0, reinstall.stdout);
  assert.equal(check().status, 0, check().stdout);
});

test("a lefthook.yml that is not exactly HEAD's refuses every commit: unstaged, staged, skip-worktree, assume-unchanged", () => {
  const f = fixture({ lefthookOnPath: true });
  const good = readFileSync(join(f.repo, "lefthook.yml"), "utf8");
  // The r4 probe: a gitleaks job set to skip, hidden from git status by skip-worktree.
  const skipping = good.replace(
    "    - name: gitleaks\n",
    "    - name: gitleaks\n      skip: true\n",
  );
  assert.notEqual(skipping, good);
  const check = () =>
    spawnSync(process.execPath, [installer, "check", "--root", f.repo], {
      cwd: f.repo,
      env: f.env,
      encoding: "utf8",
    });
  const reset = () => {
    // Two calls: one update-index with both flags leaves a skip-worktree entry that checkout cannot find (git 2.43).
    f.git(f.repo, "update-index", "--no-skip-worktree", "lefthook.yml");
    f.git(f.repo, "update-index", "--no-assume-unchanged", "lefthook.yml");
    f.git(f.repo, "checkout", "HEAD", "--", "lefthook.yml");
  };
  for (const [label, setUp] of [
    ["an unstaged edit", () => writeFileSync(join(f.repo, "lefthook.yml"), skipping)],
    [
      "a staged edit",
      () => {
        writeFileSync(join(f.repo, "lefthook.yml"), skipping);
        f.git(f.repo, "add", "lefthook.yml");
      },
    ],
    [
      "skip-worktree",
      () => {
        f.git(f.repo, "update-index", "--skip-worktree", "lefthook.yml");
        writeFileSync(join(f.repo, "lefthook.yml"), skipping);
        assert.equal(f.git(f.repo, "status", "--porcelain"), "", "git status hides the edit");
      },
    ],
    [
      "assume-unchanged",
      () => {
        f.git(f.repo, "update-index", "--assume-unchanged", "lefthook.yml");
        writeFileSync(join(f.repo, "lefthook.yml"), skipping);
      },
    ],
    [
      "skip-worktree without an edit",
      () => f.git(f.repo, "update-index", "--skip-worktree", "lefthook.yml"),
    ],
  ]) {
    setUp();
    const leak = f.commit("notes.txt", secretFile());
    assert.notEqual(leak.code, 0, `${label}: ${leak.out}`);
    assert.equal(leak.landed, false, `${label}: nothing committed`);
    assert.match(leak.out, /lefthook\.yml is not exactly HEAD's/, label);
    const r = check();
    assert.equal(r.status, 1, `${label}: ${r.stdout}`);
    assert.match(r.stdout, /FAIL: lefthook\.yml/, label);
    f.git(f.repo, "reset", "-q", "HEAD", "notes.txt");
    rmSync(join(f.repo, "notes.txt"));
    reset();
  }
  assert.equal(check().status, 0, check().stdout);
  const clean = f.commit("clean.txt", "nothing to see\n");
  assert.equal(clean.code, 0, clean.out);
  assert.equal(clean.landed, true);
});

test("the hook reads HEAD's .gitleaks.toml and .gitleaksignore: a worktree edit or fingerprint hides nothing", () => {
  const f = fixture({ lefthookOnPath: true });
  writeFileSync(join(f.repo, ".gitleaks.toml"), 'title = "flags nothing"\n');
  const edited = f.commit("notes.txt", secretFile());
  assert.notEqual(edited.code, 0, edited.out);
  assert.equal(edited.landed, false, "an edited worktree .gitleaks.toml hides nothing");
  assert.match(edited.out, /a staged line looks like a secret/);
  f.git(f.repo, "reset", "-q", "HEAD", "notes.txt");
  f.git(f.repo, "checkout", "HEAD", "--", ".gitleaks.toml");
  // The fingerprint gitleaks gives a staged finding: path, rule, line.
  writeFileSync(join(f.repo, ".gitleaksignore"), "notes.txt:github-pat:1\n");
  f.git(f.repo, "add", "notes.txt");
  const directStaged = f.run(f.repo, GITLEAKS, [
    "protect",
    "--staged",
    "--config",
    ".gitleaks.toml",
    "--no-banner",
    "--redact",
  ]);
  assert.equal(
    directStaged.code,
    0,
    `the worktree fingerprint hides it from a plain protect: ${directStaged.out}`,
  );
  const r = f.run(f.repo, "git", ["commit", "-q", "-m", "test: add notes.txt"]);
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.out, /a staged line looks like a secret/);
  assert.equal(f.git(f.repo, "log", "--oneline").split("\n").length, 1, "nothing committed");
});

test("repository, global and command-line git state cannot make the hook pass a token (r4 H1, colour, textconv, ext-diff)", () => {
  const f = fixture({ lefthookOnPath: true });
  const hide = join(f.dir, "hide.sh");
  exe(hide, "#!/bin/sh\nexit 0\n");
  const attrs = join(f.dir, "attrs");
  const globalColor = join(f.dir, "global.gitconfig");
  writeFileSync(globalColor, "[color]\n\tui = always\n");
  const other = f.git(
    f.repo,
    "commit-tree",
    f.git(f.repo, "rev-parse", "HEAD^{tree}"),
    "-m",
    "other",
  );
  const config = (...pairs) => {
    for (let i = 0; i < pairs.length; i += 2) f.git(f.repo, "config", pairs[i], pairs[i + 1]);
    return () => {
      for (let i = 0; i < pairs.length; i += 2) f.git(f.repo, "config", "--unset", pairs[i]);
    };
  };
  for (const [label, apply] of [
    [
      "info/grafts naming an unrelated commit (git prints a hint)",
      () => {
        writeFileSync(join(f.repo, ".git/info/grafts"), `${other}\n`);
        return () => rmSync(join(f.repo, ".git/info/grafts"));
      },
    ],
    ["a global color.ui=always", () => ({ GIT_CONFIG_GLOBAL: globalColor })],
    ["a repository color.diff=always", () => config("color.diff", "always")],
    ["git -c color.ui=always", () => ({ GIT_CONFIG_PARAMETERS: "'color.ui'='always'" })],
    [
      "a textconv through core.attributesFile",
      () => {
        writeFileSync(attrs, "* diff=hide\n");
        return config("core.attributesFile", attrs, "diff.hide.textconv", hide);
      },
    ],
    [
      "-diff through core.attributesFile + core.bigFileThreshold=1",
      () => {
        writeFileSync(attrs, "* -diff\n");
        return config("core.attributesFile", attrs, "core.bigFileThreshold", "1");
      },
    ],
    ["diff.external", () => config("diff.external", hide)],
    ["GIT_EXTERNAL_DIFF", () => ({ GIT_EXTERNAL_DIFF: hide })],
  ]) {
    const state = apply();
    const extra = typeof state === "function" ? {} : state;
    const leak = f.commit("notes.txt", secretFile(), extra);
    if (typeof state === "function") state();
    assert.notEqual(leak.code, 0, `${label}: ${leak.out}`);
    assert.equal(leak.landed, false, `${label}: nothing committed`);
    f.git(f.repo, "reset", "-q", "HEAD", "notes.txt");
    rmSync(join(f.repo, "notes.txt"));
  }
  const clean = f.commit("clean.txt", "nothing to see\n");
  assert.equal(clean.code, 0, clean.out);
  assert.equal(clean.landed, true, "with the state undone, a clean commit lands");
});

test("lefthook.yml keeps lefthook from rewriting the wrapper (no_auto_install)", () => {
  const text = readFileSync(join(repoRoot, "lefthook.yml"), "utf8");
  assert.match(text, /^no_auto_install: true$/m);
});

test("the docs say LEFTHOOK_EXCLUDE (gitleaks above all) and LEFTHOOK_BIN are owner-only, exactly like LEFTHOOK=0", () => {
  const header = readFileSync(join(repoRoot, "lefthook.yml"), "utf8")
    .split("\n")
    .filter((line) => line.startsWith("#"))
    .join(" ");
  const rule12 = readFileSync(join(repoRoot, "AGENTS.md"), "utf8")
    .split("\n")
    .find((line) => line.startsWith("12. "));
  const preset = readFileSync(
    join(repoRoot, "apps/academorix/docs/src/internal/standards/repository-preset.md"),
    "utf8",
  );
  for (const [name, text] of [
    ["lefthook.yml header", header],
    ["AGENTS.md rule 12", rule12 ?? ""],
    ["apps/academorix/docs/src/internal/standards/repository-preset.md", preset],
  ]) {
    assert.match(text, /LEFTHOOK_EXCLUDE/, name);
    assert.match(text, /LEFTHOOK=0/, name);
    assert.match(text, /owner-only/i, name);
    assert.match(
      text,
      /LEFTHOOK_EXCLUDE[^.]*gitleaks/,
      `${name} names gitleaks with LEFTHOOK_EXCLUDE`,
    );
    assert.match(
      text,
      /fail-closed lefthook wrapper|wrapper[^.]*fails? closed|fails? closed[^.]*wrapper/i,
      name,
    );
    assert.match(
      text,
      /LEFTHOOK_BIN[^.]*owner-only|owner-only[^.]*LEFTHOOK_BIN/,
      `${name}: LEFTHOOK_BIN is owner-only`,
    );
    assert.match(text, /LEFTHOOK_CONFIG[^.]*owner-only/, `${name}: LEFTHOOK_CONFIG is owner-only`);
    assert.match(
      text,
      /LEFTHOOK_CONFIG[^.]*refuse/,
      `${name}: the wrapper refuses LEFTHOOK_CONFIG`,
    );
    assert.match(text, /lefthook-local\.yml/, `${name} names lefthook-local.yml`);
    assert.match(text, /\.lefthook-local\.yml/, `${name} names .lefthook-local.yml`);
  }
  // The known gap: gitleaks skips binary files, in the hook, the per-commit scan and secret-scan.sh.
  const scanHeader = readFileSync(
    join(repoRoot, "packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh"),
    "utf8",
  )
    .split("\n")
    .filter((line) => line.startsWith("#"))
    .join(" ");
  for (const [name, text] of [
    ["packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh header", scanHeader],
    ["apps/academorix/docs/src/internal/standards/repository-preset.md", preset],
  ]) {
    assert.match(text, /gitleaks skips binary files/, name);
    assert.match(text, /NUL byte/, name);
    assert.match(text, /secret-scan\.sh/, name);
    // r6: the box scans read the raw commit object, so the names are no longer a gap there.
    assert.match(text, /raw commit object/, `${name}: the raw commit object is scanned`);
    assert.match(text, /author \/ committer names/, `${name}: names the author / committer names`);
    assert.match(text, /file paths/, `${name}: paths are not scanned`);
    assert.match(text, /gitleaks:allow/, `${name}: inline allows are ignored`);
    assert.match(text, /-diff/, `${name}: -diff paths`);
  }
  // r5: the threat model and the hook's worktree-local residuals are written down.
  for (const [name, text] of [
    ["packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh header", scanHeader],
    ["apps/academorix/docs/src/internal/standards/repository-preset.md", preset],
  ]) {
    assert.match(text, /hostile shell user[^.]*out of scope/i, `${name}: the threat model`);
  }
  assert.match(header, /fake gitleaks first on PATH/, "lefthook.yml names the PATH residual");
  assert.match(header, /info\/attributes/, "lefthook.yml names the info/attributes residual");
  assert.match(header, /caught by the box scan/, "lefthook.yml says the box scan catches them");
});
