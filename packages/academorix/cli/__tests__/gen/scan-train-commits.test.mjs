// node --test packages/academorix/cli/__tests__/gen/scan-train-commits.test.mjs  (pnpm hooks:test, also in pnpm ci:scripts:test)
//
// packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh (CTO hook ruling 28 Nov, ACA-2654): the box-green gate re-scans every train
// commit with gitleaks, canary first. Each case builds a temp repository and runs the real script with the real
// .gitleaks.toml and the real gitleaks (mise.toml pin; found, never skipped):
//   - a clean commit and a commit adding a token made at run time: fails, naming that sha and the rule, never the value;
//   - a token only in a commit message: fails, naming that sha (gitleaks git reads only the diff; the message is
//     scanned through gitleaks stdin);
//   - the rules are the base's: a train that fingerprints its own finding in .gitleaksignore, or swaps .gitleaks.toml
//     for one that flags nothing, still fails, and each such change is printed as REVIEW;
//   - a base that is not an ancestor of the tip is refused;
//   - a config that flags nothing (canary sabotage): fails as scanner broken, before any commit is judged;
//   - no gitleaks in reach: fails as scanner broken;
//   - a mise shim on PATH that runs only beside mise.toml (the build box): the binary it points at is used;
//   - a clean range passes; the train scope reads only HEAD's commits on none of the bases;
//   - packages/academorix/cli/src/core/scripts/ci/full-checks.sh secrets runs it (the box gate runs that);
//   - r4 (the r3 verifier's probes): an inline gitleaks:allow (patch or message), a `git replace` and a `-diff` path
//     in a bare hub's .gitattributes no longer hide a token; the train scope refuses a ref or a short sha in
//     SECRETS_BASE (and no SECRETS_BASE at all); a train that changes .gitleaksignore exits 4 until the owner lists
//     its sha in SECRETS_REVIEW_OK.
//   - r5 (the r4 verifier's probes, /work/tmp/agents/hooks-r4-verify): full-checks.sh secrets runs the BASE's scanner,
//     so a train that edits the scanner and adds a token still fails, held as REVIEW; every REVIEW path (rule files,
//     scanners, hooks, gate) exits 4; a shallow repository or info/grafts (in the clone or the bare hub) is refused
//     (exit 3); hub config, attributes and environment state (color.ui / color.diff always, diff.algorithm bogus,
//     format.pretty, a textconv through info/attributes or core.attributesFile, -diff + core.bigFileThreshold,
//     diff.external, GIT_CONFIG_COUNT / GIT_CONFIG_PARAMETERS / GIT_EXTERNAL_DIFF / GIT_GRAFT_FILE, a global config)
//     never hides a token (the scratch git folder); a gitleaks that logs an ERR line or reports another commit count
//     is a broken scanner (exit 3); message-only, mode-only, delete-only, pure-rename, removal-only and empty-file
//     commits are not mistaken for a broken scan.
//   - r6 (the r5 verifier's probes, /work/tmp/agents/hooks-r5-verify): B1, the raw commit object is scanned too, so an
//     `encoding` header (UTF-16LE, UTF-16, IBM037) over a plain message, a token in an extra header and a token in the
//     author name all fail; B2, gitleaks is never resolved in the checkout: GITLEAKS must be absolute, a gitleaks inside
//     the checkout or its git folder (or a symlink there) is refused (exit 3), and with GITLEAKS unset mise names the
//     BASE's pin from a temp folder, so a train with mise.local.toml / .mise.toml / .tool-versions / .config/mise.toml
//     and its own fake gitleaks fails both scanners (end to end, real mise); every mise config file is a REVIEW path.
//   - r6b: every file the box mise (2026.11.9) reads from the repository root (config files and their .local / .<env>
//     twins, conf.d fragments, .tool-versions, miserc, lockfiles, the .config/mise, .mise and mise folders) is a REVIEW
//     path: one test per review_paths pattern, a one-commit train touching each file it stands for exits 4.
// No token-shaped literal sits in this file: the planted value is generated at run time.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const script = join(
  repoRoot,
  "packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh",
);
const config = join(repoRoot, ".gitleaks.toml");

function gitleaksBinary() {
  const viaMise = spawnSync("mise", ["which", "gitleaks"], { cwd: repoRoot, encoding: "utf8" });
  if (viaMise.status === 0 && existsSync(viaMise.stdout.trim())) return viaMise.stdout.trim();
  const onPath = spawnSync("sh", ["-c", "command -v gitleaks"], { encoding: "utf8" });
  assert.equal(onPath.status, 0, "gitleaks is needed: mise install (pinned in mise.toml)");
  return realpathSync(onPath.stdout.trim());
}
const GITLEAKS = gitleaksBinary();

function plantedToken() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return `${["gh", "p_"].join("")}${[...randomBytes(36)].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

const work = mkdtempSync(join(tmpdir(), "scan-train-commits-"));
after(() => rmSync(work, { recursive: true, force: true }));
let n = 0;

const env = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: work,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.test",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.test",
  GITLEAKS,
  SECRET_SCAN_CONFIG: config,
  TMPDIR: work,
};

function fixtureRepo() {
  const dir = join(work, `repo-${n++}`);
  mkdirSync(dir, { recursive: true });
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  const commit = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    git("add", path);
    // No hooks in a fresh temp repository (only git's inactive samples); the script judges these commits.
    git("commit", "-q", "-m", `test: change ${path}`);
    return git("rev-parse", "HEAD");
  };
  /** Run the script; an `extra` value of null removes that variable. */
  const scan = (args = [], extra = {}) => {
    const merged = { ...env, ...extra };
    for (const [key, value] of Object.entries(merged)) if (value === null) delete merged[key];
    const r = spawnSync("bash", [script, ...args], {
      cwd: dir,
      env: merged,
      encoding: "utf8",
    });
    assert.equal(r.error, undefined, String(r.error));
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  /** A commit that changes no file and carries `message`. */
  const commitMessage = (message) => {
    git("commit", "-q", "--allow-empty", "-m", message);
    return git("rev-parse", "HEAD");
  };
  /** A commit object written as given (plumbing, no hook) on top of HEAD, with HEAD's tree; HEAD moves to it. */
  const rawCommit = (headers, message) => {
    const tree = git("rev-parse", "HEAD^{tree}");
    const parent = git("rev-parse", "HEAD");
    const r = spawnSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], {
      cwd: dir,
      env,
      input: `tree ${tree}\nparent ${parent}\n${headers}\n${message}`,
      encoding: "utf8",
    });
    assert.equal(r.status, 0, `git hash-object: ${r.stderr}`);
    const sha = r.stdout.trim();
    git("reset", "-q", "--hard", sha);
    return sha;
  };
  return { dir, git, commit, commitMessage, rawCommit, scan };
}

test("a commit adding a token fails, naming that sha and the rule, never the value", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  const clean = repo.commit("src/a.txt", "nothing to see\n");
  const token = plantedToken();
  const leak = repo.commit("src/config.txt", `deploy_token = "${token}"\n`);
  const later = repo.commit("src/b.txt", "still nothing\n");
  const r = repo.scan([base, "HEAD"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /canary flagged/);
  assert.match(r.out, /3 commit\(s\) in/);
  assert.match(r.out, new RegExp(`FINDING  ${leak}  rules: github-pat`));
  assert.ok(!r.out.includes(`FINDING  ${clean}`), "the clean commit is not named");
  assert.ok(!r.out.includes(`FINDING  ${later}`));
  assert.ok(!r.out.includes(token), "the value never appears");
  assert.ok(!r.out.includes(token.slice(4, 20)), "not even part of it");
});

test("a token only in a commit message fails, naming that sha, never the value", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  const clean = repo.commit("src/a.txt", "nothing to see\n");
  const token = plantedToken();
  const message = repo.commitMessage(`fix: rotate the deploy token\n\ndeploy_token = "${token}"\n`);
  const r = repo.scan([base, "HEAD"]);
  assert.equal(r.code, 1, r.out);
  assert.match(
    r.out,
    /message: github-pat\); the scanner works/,
    "the canary went through the message scan",
  );
  assert.match(r.out, new RegExp(`FINDING  ${message}  rules: github-pat`));
  assert.ok(!r.out.includes(`FINDING  ${clean}`), "the clean commit is not named");
  assert.ok(!r.out.includes(token), "the value never appears");
  assert.ok(!r.out.includes(token.slice(4, 20)), "not even part of it");
});

test("the base's rules: a train fingerprinting its own finding or swapping .gitleaks.toml still fails, marked REVIEW", () => {
  const repo = fixtureRepo();
  writeFileSync(join(repo.dir, ".gitleaks.toml"), readFileSync(config, "utf8"));
  repo.git("add", ".gitleaks.toml");
  const base = repo.commit(".gitleaksignore", "# accepted findings, by fingerprint\n");
  const leak = repo.commit("src/config.txt", `deploy_token = "${plantedToken()}"\n`);
  const fingerprint = `${leak}:src/config.txt:github-pat:1`;
  const ignored = repo.commit(
    ".gitleaksignore",
    `# accepted findings, by fingerprint\n${fingerprint}\n`,
  );
  // The fingerprint is real: with the tip's .gitleaksignore, gitleaks itself lets the leak through.
  const direct = (ignorePath) =>
    spawnSync(
      GITLEAKS,
      [
        "git",
        "--config",
        config,
        "--gitleaks-ignore-path",
        ignorePath,
        "--redact",
        "--no-banner",
        `--log-opts=-1 ${leak}`,
        ".",
      ],
      { cwd: repo.dir, env, encoding: "utf8" },
    ).status;
  assert.equal(
    direct(join(repo.dir, ".gitleaksignore")),
    0,
    "the tip's fingerprint hides the leak",
  );
  const swapped = repo.commit(".gitleaks.toml", 'title = "flags nothing"\n');

  const noOverride = { SECRET_SCAN_CONFIG: null };
  const r = repo.scan([base, "HEAD"], noOverride);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /config from the base's \.gitleaks\.toml/);
  assert.match(r.out, /fingerprints from the base's \.gitleaksignore/);
  assert.match(r.out, /canary flagged/, "the base's config, not the tip's that flags nothing");
  assert.match(r.out, new RegExp(`FINDING  ${leak}  rules: github-pat`));
  assert.match(r.out, new RegExp(`REVIEW   ${ignored}  changes \\.gitleaksignore`));
  assert.match(r.out, new RegExp(`REVIEW   ${swapped}  changes \\.gitleaks\\.toml`));
  assert.ok(
    !r.out.includes(`REVIEW   ${leak}`),
    "a commit that leaves the rule files alone is not marked",
  );

  repo.git("update-ref", "refs/remotes/origin/development", base);
  const train = repo.scan([], { ...noOverride, SECRETS_BASE: base });
  assert.equal(train.code, 1, train.out);
  assert.match(train.out, new RegExp(`FINDING  ${leak}  rules: github-pat`));
  assert.match(train.out, new RegExp(`REVIEW   ${ignored}  changes \\.gitleaksignore`));
});

test("a base that is not an ancestor of the tip is refused (exit 2)", () => {
  const repo = fixtureRepo();
  repo.commit("README.md", "# fixture\n");
  repo.git("checkout", "-q", "-b", "side");
  const side = repo.commit("side.txt", "side\n");
  repo.git("checkout", "-q", "main");
  repo.commit("src/a.txt", "nothing\n");
  const r = repo.scan([side, "main"]);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /is not an ancestor of tip main: refused/);
  assert.doesNotMatch(r.out, /FINDING|commit\(s\) clean/);
});

test("canary sabotage: a config that flags nothing fails as scanner broken, before any commit is judged", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  repo.commit("src/config.txt", `deploy_token = "${plantedToken()}"\n`);
  const empty = join(work, `empty-${n++}.toml`);
  writeFileSync(empty, 'title = "flags nothing"\n');
  const r = repo.scan([base, "HEAD"], { SECRET_SCAN_CONFIG: empty });
  assert.equal(r.code, 3, r.out);
  assert.match(r.out, /SCANNER BROKEN: gitleaks stdin did not flag the canary/);
  assert.doesNotMatch(r.out, /FINDING|commit\(s\) clean/);
});

test("no gitleaks in reach fails as scanner broken", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  repo.commit("src/a.txt", "nothing\n");
  const missing = repo.scan([base, "HEAD"], { GITLEAKS: join(work, "no-such-gitleaks") });
  assert.equal(missing.code, 3, missing.out);
  assert.match(missing.out, /SCANNER BROKEN: gitleaks not found/);
  // GITLEAKS unset and no mise.toml in the base: nothing pins gitleaks, and gitleaks on PATH is never taken.
  const unpinned = repo.scan([base, "HEAD"], { GITLEAKS: null });
  assert.equal(unpinned.code, 3, unpinned.out);
  assert.match(
    unpinned.out,
    /SCANNER BROKEN: gitleaks not found: GITLEAKS is unset and the base \S+ has no mise\.toml/,
  );
  const bare = { ...env, PATH: "/usr/bin:/bin" };
  delete bare.GITLEAKS;
  const sandbox = spawnSync("sh", ["-c", "command -v gitleaks || command -v mise"], {
    env: bare,
    encoding: "utf8",
  });
  assert.notEqual(
    sandbox.status,
    0,
    `/usr/bin:/bin must hold neither gitleaks nor mise: ${sandbox.stdout}`,
  );
  const r = spawnSync("bash", [script, base, "HEAD"], {
    cwd: repo.dir,
    env: bare,
    encoding: "utf8",
  });
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /SCANNER BROKEN: gitleaks not found/);
});

test("GITLEAKS unset: mise names the base's pin from a temp folder holding only that pin, never the checkout or PATH", () => {
  const repo = fixtureRepo();
  const base = repo.commit("mise.toml", '[tools]\nnode = "24.22.0"\ngitleaks = "8.30.1"\n');
  repo.commit("src/a.txt", "nothing to see\n");
  // The checkout's own mise config would name another gitleaks; the scan never reads it.
  writeFileSync(join(repo.dir, "mise.local.toml"), '[tools]\ngitleaks = "path:./fake"\n');
  const bin = join(work, `mise-bin-${n++}`);
  mkdirSync(bin, { recursive: true });
  const log = join(bin, "mise.log");
  const marker = join(bin, "path-gitleaks-ran");
  // gitleaks on PATH (a shim, or anything else): never run.
  writeFileSync(join(bin, "gitleaks"), `#!/bin/sh\ntouch "${marker}"\nexec "${GITLEAKS}" "$@"\n`);
  // mise: logs where it runs and what it sees, and names the real binary only for the exact base pin.
  writeFileSync(
    join(bin, "mise"),
    `#!/bin/sh\n{ echo "cwd=$(pwd -P)"; echo "ceiling=$MISE_CEILING_PATHS"; echo "trusted=$MISE_TRUSTED_CONFIG_PATHS"; ls -A; cat mise.toml; } >>"${log}" 2>&1\n[ "$1 $2" = "which gitleaks" ] && grep -qx 'gitleaks = "8.30.1"' mise.toml && [ ! -e mise.local.toml ] && { echo "${GITLEAKS}"; exit 0; }\nexit 1\n`,
  );
  chmodSync(join(bin, "gitleaks"), 0o755);
  chmodSync(join(bin, "mise"), 0o755);
  const r = repo.scan([base, "HEAD"], {
    GITLEAKS: null,
    PATH: `${bin}:/usr/bin:/bin`,
    MISE_TRUSTED_CONFIG_PATHS: repo.dir,
  });
  assert.equal(r.code, 0, r.out);
  assert.match(
    r.out,
    /gitleaks .* \(from the base's mise\.toml pin \(8\.30\.1\), outside the checkout\)/,
  );
  assert.match(r.out, /canary flagged/);
  assert.match(r.out, /1 commit\(s\) clean/);
  const seen = readFileSync(log, "utf8");
  assert.doesNotMatch(
    seen,
    new RegExp(`cwd=${realpathSync(repo.dir)}`),
    "mise never runs in the checkout",
  );
  assert.match(
    seen,
    /^mise\.toml\n\[tools\]\ngitleaks = "8\.30\.1"\n/m,
    "the folder holds only the base's pin",
  );
  assert.match(seen, /^ceiling=\/\S+\/mise$/m, "no parent folder's mise config");
  assert.match(seen, /^trusted=$/m, "no MISE_* variable reaches mise");
  assert.ok(!existsSync(marker), "gitleaks on PATH never runs");
  // A pin that is not a plain version (path:, a backend) is refused.
  const odd = fixtureRepo();
  const oddBase = odd.commit("mise.toml", '[tools]\ngitleaks = "path:./tools/gl"\n');
  odd.commit("src/a.txt", "nothing\n");
  const refused = odd.scan([oddBase, "HEAD"], { GITLEAKS: null, PATH: `${bin}:/usr/bin:/bin` });
  assert.equal(refused.code, 3, refused.out);
  assert.match(refused.out, /pins no plain gitleaks version/);
});

test("a gitleaks inside the checkout or its git folder, a symlink there, a shim or a relative GITLEAKS is refused (exit 3)", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  repo.commit("src/a.txt", "nothing\n");
  const inTree = join(repo.dir, "tools/gitleaks");
  mkdirSync(dirname(inTree), { recursive: true });
  writeFileSync(inTree, `#!/bin/sh\nexec "${GITLEAKS}" "$@"\n`);
  chmodSync(inTree, 0o755);
  const inGitDir = join(repo.dir, ".git/gitleaks");
  writeFileSync(inGitDir, `#!/bin/sh\nexec "${GITLEAKS}" "$@"\n`);
  chmodSync(inGitDir, 0o755);
  // A link outside the checkout to a script inside it: resolved, still refused.
  const outsideLink = join(work, `gitleaks-link-${n++}`);
  spawnSync("ln", ["-s", inTree, outsideLink]);
  for (const [label, value] of [
    ["in the tree", inTree],
    ["in the git folder", inGitDir],
    ["a link to the tree", outsideLink],
  ]) {
    const r = repo.scan([base, "HEAD"], { GITLEAKS: value });
    assert.equal(r.code, 3, `${label}: ${r.out}`);
    assert.match(
      r.out,
      /SCANNER BROKEN: gitleaks at \S+ is inside the checkout or its git folder/,
      label,
    );
    assert.doesNotMatch(r.out, /canary flagged/, label);
  }
  const relative = repo.scan([base, "HEAD"], { GITLEAKS: "tools/gitleaks" });
  assert.equal(relative.code, 3, relative.out);
  assert.match(relative.out, /GITLEAKS must be an absolute path/);
  // mise's shim is mise itself: it picks the binary by the folder it runs in.
  const shimDir = join(work, `shim-${n++}`);
  mkdirSync(shimDir, { recursive: true });
  writeFileSync(join(shimDir, "mise"), `#!/bin/sh\nexec "${GITLEAKS}" "$@"\n`);
  chmodSync(join(shimDir, "mise"), 0o755);
  spawnSync("ln", ["-s", join(shimDir, "mise"), join(shimDir, "gitleaks")]);
  const shim = repo.scan([base, "HEAD"], { GITLEAKS: join(shimDir, "gitleaks") });
  assert.equal(shim.code, 3, shim.out);
  assert.match(shim.out, /is mise \(a shim\)/);
});

test("a clean range passes; an empty range passes after the canary", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  repo.commit("src/a.txt", "nothing to see\n");
  repo.commit("src/b.txt", `export const apiKey = "fake-not-a-key";\n`);
  const r = repo.scan([base, "HEAD"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /canary flagged/);
  assert.match(r.out, /2 commit\(s\) clean/);
  const none = repo.scan(["HEAD", "HEAD"]);
  assert.equal(none.code, 0, none.out);
  assert.match(none.out, /0 commit\(s\) clean/);
});

test("train scope: only HEAD's commits on none of the bases; a merge is scanned against its first parent", () => {
  const repo = fixtureRepo();
  repo.commit("README.md", "# fixture\n");
  const landed = repo.commit("old/config.txt", `deploy_token = "${plantedToken()}"\n`);
  repo.git("update-ref", "refs/remotes/origin/development", landed);
  repo.git("checkout", "-q", "-b", "side");
  const side = repo.commit("side/config.txt", `deploy_token = "${plantedToken()}"\n`);
  repo.git("checkout", "-q", "main");
  repo.commit("src/a.txt", "nothing\n");
  repo.git("merge", "-q", "--no-ff", "-m", "chore: merge side", "side");
  const merge = repo.git("rev-parse", "HEAD");
  const r = repo.scan([], { SECRETS_BASE: landed });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, new RegExp(`3 commit\\(s\\) in HEAD on none of ${landed}`));
  // The base's sha is named once, as the base; the landed commit is never judged.
  assert.equal(r.out.split(landed).length - 1, 1, "a landed commit is not re-judged");
  assert.match(r.out, new RegExp(`FINDING  ${side}  rules: github-pat`));
  assert.match(
    r.out,
    new RegExp(`FINDING  ${merge}  rules: github-pat`),
    "the merge brings it to main",
  );
  const named = repo.scan([], { SECRETS_BASE: "no-such-ref" });
  assert.equal(named.code, 2, named.out);
});

test("an inline gitleaks:allow hides nothing: in the patch or in the message (--ignore-gitleaks-allow)", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  const patch = repo.commit("src/a.txt", `x = "${plantedToken()}" # gitleaks:allow\n`);
  const message = repo.commitMessage(`fix: rotate\n\nt ${plantedToken()} gitleaks:allow\n`);
  const r = repo.scan([base, "HEAD"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, new RegExp(`FINDING  ${patch}  rules: github-pat`));
  assert.match(r.out, new RegExp(`FINDING  ${message}  rules: github-pat`));
});

test("git replace hides nothing: the replaced commit's own content is scanned (GIT_NO_REPLACE_OBJECTS)", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  const bad = repo.commit("src/k.txt", `x = "${plantedToken()}"\n`);
  repo.git("checkout", "-q", "-b", "clean", base);
  const good = repo.commit("src/k.txt", "clean\n");
  repo.git("checkout", "-q", "main");
  repo.git("replace", bad, good);
  assert.equal(
    repo.git("show", "--format=", bad, "--", "src/k.txt").includes("clean"),
    true,
    "with the replace ref, git shows the clean commit under the leaking sha",
  );
  const r = repo.scan([base, bad]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, new RegExp(`FINDING  ${bad}  rules: github-pat`));
});

test("a -diff path in a bare hub's .gitattributes hides nothing (--text)", () => {
  const src = fixtureRepo();
  src.commit(".gitattributes", ".flow/lock.json linguist-generated -diff\n");
  const base = src.git("rev-parse", "HEAD");
  const hub = join(work, `hub-${n++}.git`);
  const wt = join(work, `hub-wt-${n++}`);
  const git = (cwd, ...args) => {
    const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git(work, "clone", "-q", "--bare", src.dir, hub);
  git(hub, "worktree", "add", "-q", "-b", "train", wt, base);
  // git 2.42+ applies HEAD's .gitattributes in the bare hub too, where the scan's gitleaks reads the history.
  assert.equal(
    git(wt, "check-attr", "diff", "--", ".flow/lock.json"),
    ".flow/lock.json: diff: unset",
    "git treats the path as binary for diffs",
  );
  mkdirSync(join(wt, ".flow"), { recursive: true });
  writeFileSync(join(wt, ".flow/lock.json"), `{"k": "${plantedToken()}"}\n`);
  git(wt, "add", ".flow/lock.json");
  git(wt, "commit", "-q", "-m", "test: lock");
  const lock = git(wt, "rev-parse", "HEAD");
  const r = spawnSync("bash", [script, base, "HEAD"], { cwd: wt, env, encoding: "utf8" });
  const out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 1, out);
  assert.match(out, new RegExp(`FINDING  ${lock}  rules: github-pat`));
});

test("train scope trusts no ref: no SECRETS_BASE, a ref or a short sha is refused; a full sha is scanned", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  const leak = repo.commit("src/config.txt", `deploy_token = "${plantedToken()}"\n`);
  repo.git("update-ref", "refs/remotes/origin/development", base);
  repo.git("branch", "development", base);
  for (const [label, extra] of [
    ["no SECRETS_BASE", { SECRETS_BASE: null }],
    ["an empty SECRETS_BASE", { SECRETS_BASE: "" }],
    ["a remote ref", { SECRETS_BASE: "origin/development" }],
    ["a branch", { SECRETS_BASE: "development" }],
    ["a short sha", { SECRETS_BASE: base.slice(0, 12) }],
    ["a ref beside a sha", { SECRETS_BASE: `${base} main` }],
    ["an upper-case sha", { SECRETS_BASE: base.toUpperCase() }],
  ]) {
    const r = repo.scan([], extra);
    assert.equal(r.code, 2, `${label}: ${r.out}`);
    assert.match(r.out, /refs are never trusted|not a full (40-hex )?commit sha/, label);
    assert.doesNotMatch(r.out, /canary|FINDING|commit\(s\) clean/, `${label}: nothing scanned`);
  }
  // The trap a ref allows: moved to the tip, it empties the range (what the refusal prevents).
  repo.git("update-ref", "refs/remotes/origin/development", leak);
  const r = repo.scan([], { SECRETS_BASE: base });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, new RegExp(`FINDING  ${leak}  rules: github-pat`));
});

test("a train that changes .gitleaksignore exits 4 (owner review) until SECRETS_REVIEW_OK lists its sha", () => {
  const repo = fixtureRepo();
  const base = repo.commit(".gitleaksignore", "# accepted findings, by fingerprint\n");
  repo.commit("src/a.txt", "nothing to see\n");
  const change = repo.commit(
    ".gitleaksignore",
    "# accepted findings, by fingerprint\n# reviewed\n",
  );
  const r = repo.scan([base, "HEAD"]);
  assert.equal(r.code, 4, r.out);
  assert.match(
    r.out,
    new RegExp(`REVIEW   ${change}  changes \\.gitleaksignore .*owner review needed`),
  );
  assert.match(r.out, new RegExp(`OWNER REVIEW NEEDED: ${change}`));
  const other = repo.scan([base, "HEAD"], { SECRETS_REVIEW_OK: base });
  assert.equal(other.code, 4, `another sha does not clear it: ${other.out}`);
  const short = repo.scan([base, "HEAD"], { SECRETS_REVIEW_OK: change.slice(0, 12) });
  assert.equal(short.code, 2, `a short sha is refused: ${short.out}`);
  const ok = repo.scan([base, "HEAD"], { SECRETS_REVIEW_OK: `${base} ${change}` });
  assert.equal(ok.code, 0, ok.out);
  assert.match(
    ok.out,
    new RegExp(`REVIEW   ${change}  changes \\.gitleaksignore .*read by the owner`),
  );
  assert.match(ok.out, /2 commit\(s\) clean/);
  const train = repo.scan([], { SECRETS_BASE: base });
  assert.equal(train.code, 4, train.out);
});

test("usage: one argument, or a base that is not a commit, is refused", () => {
  const repo = fixtureRepo();
  repo.commit("README.md", "# fixture\n");
  assert.equal(repo.scan(["HEAD"]).code, 2);
  const r = repo.scan(["nope", "HEAD"]);
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /base nope is not a commit/);
});

test("full-checks.sh secrets runs the base's copies of both scanners, the per-commit scan first", () => {
  const text = readFileSync(
    join(repoRoot, "packages/academorix/cli/src/core/scripts/ci/full-checks.sh"),
    "utf8",
  );
  const body = text.slice(text.indexOf("secret_scan() {"), text.indexOf("pilot_specs() {"));
  const perCommit = body.indexOf(
    'base_copy "$base" packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh',
  );
  const history = body.indexOf(
    'base_copy "$base" packages/academorix/cli/src/core/scripts/ci/secret-scan.sh',
  );
  assert.ok(
    perCommit > 0,
    "secret_scan takes packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh from the base",
  );
  assert.ok(history > perCommit, "the canary-first scan runs before the history and tree scan");
  assert.match(body, /bash "\$work\/scan-train-commits\.sh"/);
  assert.match(body, /bash "\$work\/secret-scan\.sh" train/);
  assert.doesNotMatch(body, /bash (tools|ci)\/scripts\//, "never the train's copy");
  assert.match(text, /^secrets\) secret_scan ;;$/m);
});

/** A repository whose base commit carries this repository's scanners and rules, the way the real base does. */
function baseWithScanners() {
  const repo = fixtureRepo();
  repo.commit("README.md", "# fixture, before the scanners\n");
  for (const path of [
    ".gitleaks.toml",
    "packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh",
    "packages/academorix/cli/src/core/scripts/ci/secret-scan.sh",
  ]) {
    mkdirSync(dirname(join(repo.dir, path)), { recursive: true });
    writeFileSync(join(repo.dir, path), readFileSync(join(repoRoot, path), "utf8"));
    repo.git("add", path);
  }
  repo.git("commit", "-q", "-m", "chore: the base, with its scanners");
  return { repo, base: repo.git("rev-parse", "HEAD") };
}

/** packages/academorix/cli/src/core/scripts/ci/full-checks.sh secrets on `dir`, as the box step runs it (FULL_CHECKS_ROOT, SECRETS_BASE). */
function fullChecksSecrets(dir, extra) {
  const merged = { ...env, SECRET_SCAN_CONFIG: undefined, FULL_CHECKS_ROOT: dir, ...extra };
  for (const [key, value] of Object.entries(merged)) if (value === undefined) delete merged[key];
  const r = spawnSync(
    "bash",
    [join(repoRoot, "packages/academorix/cli/src/core/scripts/ci/full-checks.sh"), "secrets"],
    {
      cwd: dir,
      env: merged,
      encoding: "utf8",
    },
  );
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

test("D1: a train that edits both scanners to pass and adds a token still fails on the base's scanner, held as REVIEW", () => {
  const { repo, base } = baseWithScanners();
  const neuter = "#!/usr/bin/env bash\necho 'scanner: all clean'\nexit 0\n";
  const scanner = repo.commit(
    "packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh",
    neuter,
  );
  const history = repo.commit("packages/academorix/cli/src/core/scripts/ci/secret-scan.sh", neuter);
  const leak = repo.commit("src/config.txt", `deploy_token = "${plantedToken()}"\n`);
  // The train's own copies would pass it: that is what running the base's copies prevents.
  const own = spawnSync(
    "bash",
    ["packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh"],
    {
      cwd: repo.dir,
      env: { ...env, SECRETS_BASE: base },
      encoding: "utf8",
    },
  );
  assert.equal(own.status, 0, "the train's scanner passes everything");
  const r = fullChecksSecrets(repo.dir, { SECRETS_BASE: base });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /canary flagged/, "the base's scanner ran");
  assert.doesNotMatch(r.out, /scanner: all clean/, "the train's scanners never ran");
  assert.match(r.out, new RegExp(`FINDING  ${leak}  rules: github-pat`));
  assert.match(
    r.out,
    new RegExp(
      `REVIEW   ${scanner}  changes packages/academorix/cli/src/core/scripts/deploy/scan-train-commits\\.sh .*owner review needed`,
    ),
  );
  assert.match(
    r.out,
    new RegExp(
      `REVIEW   ${history}  changes packages/academorix/cli/src/core/scripts/ci/secret-scan\\.sh`,
    ),
  );
  assert.match(r.out, /FAIL  gitleaks per train commit \(canary first; the base's scanner\)/);
  assert.match(r.out, /FAIL  gitleaks \(the train's own history and tree; the base's scanner\)/);
  assert.match(r.out, /src\/config\.txt/, "the history scan names the file");

  for (const [label, value] of [
    ["no SECRETS_BASE", undefined],
    ["a ref", "main"],
    ["a short sha", base.slice(0, 12)],
  ]) {
    const refused = fullChecksSecrets(repo.dir, { SECRETS_BASE: value });
    assert.equal(refused.code, 1, `${label}: ${refused.out}`);
    assert.match(refused.out, /SECRETS_BASE must start with the base's 40-hex commit sha/, label);
    assert.match(refused.out, /FAIL  gitleaks per train commit/, label);
    assert.doesNotMatch(refused.out, /scanner: all clean|canary flagged/, `${label}: nothing ran`);
  }
  const old = repo.git("rev-list", "--max-parents=0", "HEAD");
  const none = fullChecksSecrets(repo.dir, { SECRETS_BASE: old });
  assert.equal(none.code, 1, none.out);
  assert.match(
    none.out,
    /has no packages\/academorix\/cli\/src\/core\/scripts\/deploy\/scan-train-commits\.sh: the first train that brings it is the owner's call/,
  );
});

test("every REVIEW path (rule files, scanners, hooks, gate) is held as REVIEW and exits 4 until the owner lists it", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  const paths = [
    ".gitleaks.toml",
    ".gitleaksignore",
    "packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh",
    "packages/academorix/cli/src/core/scripts/ci/secret-scan.sh",
    "packages/academorix/cli/src/core/scripts/ci/full-checks.sh",
    "mise.toml",
    "lefthook.yml",
    "packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs",
    ".github/workflows/full-checks.yml",
    // r6: every mise config file mise reads from the repository root (each can name its own gitleaks or lefthook).
    "mise.local.toml",
    ".mise.toml",
    "mise.ci.toml",
    ".mise.local.toml",
    ".tool-versions",
    ".config/mise.toml",
    ".config/mise/config.toml",
    "mise/config.toml",
    ".mise/config.toml",
  ];
  const shas = paths.map((path) => repo.commit(path, `# ${path}\n`));
  const other = repo.commit("tools/scripts/other.sh", "# not a REVIEW path\n");
  const r = repo.scan([base, "HEAD"]);
  assert.equal(r.code, 4, r.out);
  paths.forEach((path, i) => {
    assert.match(
      r.out,
      new RegExp(
        `REVIEW   ${shas[i]}  changes ${path.replaceAll(".", "\\.")} .*owner review needed`,
      ),
      path,
    );
  });
  assert.ok(!r.out.includes(`REVIEW   ${other}`), "another path is not held");
  assert.match(r.out, /18 change\(s\) to the scan's rule, scanner, hook or gate files/);
  const ok = repo.scan([base, "HEAD"], { SECRETS_REVIEW_OK: shas.join(" ") });
  assert.equal(ok.code, 0, ok.out);
});

// r6b: each mise pattern of review_paths, with the files the box mise (2026.11.9) reads that it stands for (checked on
// the box: `mise config ls` in a scratch folder holding every candidate, with and without MISE_ENV; a garbage lockfile
// or miserc that mise fails to parse). <env> is "ci" here.
const misePatterns = [
  ["mise.toml", ["mise.toml"]],
  ["mise.local.toml", ["mise.local.toml"]],
  [".mise.toml", [".mise.toml"]],
  [".mise.local.toml", [".mise.local.toml"]],
  ["mise.*.toml", ["mise.ci.toml", "mise.ci.local.toml"]],
  [".mise.*.toml", [".mise.ci.toml", ".mise.ci.local.toml"]],
  [".tool-versions", [".tool-versions"]],
  [".miserc.toml", [".miserc.toml"]],
  [".miserc.*.toml", [".miserc.local.toml"]],
  [".config/miserc.toml", [".config/miserc.toml"]],
  [".config/miserc.*.toml", [".config/miserc.local.toml"]],
  ["mise.lock", ["mise.lock"]],
  ["mise.*.lock", ["mise.local.lock", "mise.ci.lock", "mise.ci.local.lock"]],
  [".config/mise.toml", [".config/mise.toml"]],
  [".config/mise.local.toml", [".config/mise.local.toml"]],
  [".config/mise.*.toml", [".config/mise.ci.toml", ".config/mise.ci.local.toml"]],
  [".config/mise.lock", [".config/mise.lock"]],
  [".config/mise.*.lock", [".config/mise.local.lock", ".config/mise.ci.lock"]],
  [".config/mise/config.toml", [".config/mise/config.toml"]],
  [".config/mise/config.local.toml", [".config/mise/config.local.toml"]],
  [
    ".config/mise/config.*.toml",
    [".config/mise/config.ci.toml", ".config/mise/config.ci.local.toml"],
  ],
  [".config/mise/mise.toml", [".config/mise/mise.toml"]],
  [".config/mise/mise.local.toml", [".config/mise/mise.local.toml"]],
  [
    ".config/mise/conf.d/*.toml",
    [
      ".config/mise/conf.d/node.toml",
      ".config/mise/conf.d/node.ci.toml",
      ".config/mise/conf.d/tools/mise.toml",
      ".config/mise/conf.d/tools/mise.local.toml",
      ".config/mise/conf.d/tools/mise.ci.toml",
    ],
  ],
  [".config/mise/mise.lock", [".config/mise/mise.lock"]],
  [".config/mise/mise.*.lock", [".config/mise/mise.local.lock"]],
  [".mise/config.toml", [".mise/config.toml"]],
  [".mise/config.local.toml", [".mise/config.local.toml"]],
  [".mise/config.*.toml", [".mise/config.ci.toml", ".mise/config.ci.local.toml"]],
  [".mise/conf.d/*.toml", [".mise/conf.d/node.toml", ".mise/conf.d/tools/mise.toml"]],
  [".mise/mise.lock", [".mise/mise.lock"]],
  [".mise/mise.*.lock", [".mise/mise.local.lock"]],
  ["mise/config.toml", ["mise/config.toml"]],
  ["mise/config.local.toml", ["mise/config.local.toml"]],
  ["mise/config.*.toml", ["mise/config.ci.toml", "mise/config.ci.local.toml"]],
  ["mise/conf.d/*.toml", ["mise/conf.d/node.toml", "mise/conf.d/tools/mise.toml"]],
  ["mise/mise.lock", ["mise/mise.lock"]],
  ["mise/mise.*.lock", ["mise/mise.local.lock"]],
  // The three folders are held whole: mise reads its tasks there too.
  [".config/mise", [".config/mise/tasks/build"]],
  [".mise", [".mise/tasks/build"]],
  ["mise", ["mise/tasks/build"]],
];

/** One repository: per pattern, one commit per file, in order; the range before..last is that pattern's train. */
function misePatternRepo() {
  const repo = fixtureRepo();
  let before = repo.commit("README.md", "# fixture\n");
  const trains = new Map();
  for (const [pattern, files] of misePatterns) {
    const shas = files.map((file) => repo.commit(file, `# ${file}\n`));
    trains.set(pattern, { before, shas });
    before = shas[shas.length - 1];
  }
  const near = ["docs/mise.md", "mise-notes.txt", ".mise.lock"].map((file) =>
    repo.commit(file, `# ${file}\n`),
  );
  return { repo, trains, near: { before, shas: near } };
}
let misePatternFixture;
const miseFixture = () => (misePatternFixture ??= misePatternRepo());

for (const [pattern, files] of misePatterns) {
  test(`a train touching the mise path ${pattern} exits 4 (REVIEW)`, () => {
    const { repo, trains } = miseFixture();
    const { before, shas } = trains.get(pattern);
    const r = repo.scan([before, shas[shas.length - 1]]);
    assert.equal(r.code, 4, r.out);
    files.forEach((file, i) => {
      assert.match(
        r.out,
        new RegExp(
          `REVIEW   ${shas[i]}  changes ${file.replaceAll(".", "\\.")} .*owner review needed`,
        ),
        file,
      );
    });
    assert.match(
      r.out,
      new RegExp(`${files.length} change\\(s\\) to the scan's rule, scanner, hook or gate files`),
    );
  });
}

test("a near miss of a mise path (docs/mise.md, mise-notes.txt, .mise.lock: mise reads none) is not held", () => {
  const { repo, near } = miseFixture();
  const r = repo.scan([near.before, near.shas[near.shas.length - 1]]);
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.out.includes("REVIEW   "), r.out);
});

test("a shallow repository or info/grafts is refused (exit 3): they rewrite which commits the history holds", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  const leak = repo.commit("src/config.txt", `deploy_token = "${plantedToken()}"\n`);
  repo.commit("src/a.txt", "nothing\n");
  const control = repo.scan([], { SECRETS_BASE: base });
  assert.equal(control.code, 1, control.out);
  // A graft that makes the tip a root hides every earlier train commit from git rev-list (the r4 K3 probe).
  writeFileSync(join(repo.dir, ".git/info/grafts"), `${repo.git("rev-parse", "HEAD")}\n`);
  const grafts = repo.scan([], { SECRETS_BASE: base });
  assert.equal(grafts.code, 3, grafts.out);
  assert.match(grafts.out, /SCANNER BROKEN: the repository has info\/grafts/);
  assert.doesNotMatch(grafts.out, /commit\(s\) clean/);
  rmSync(join(repo.dir, ".git/info/grafts"));
  // A shallow boundary at the leaking commit's child hides the leak (the r4 K4 probe).
  writeFileSync(join(repo.dir, ".git/shallow"), `${repo.git("rev-parse", "HEAD")}\n`);
  const shallow = repo.scan([], { SECRETS_BASE: base });
  assert.equal(shallow.code, 3, shallow.out);
  assert.match(shallow.out, /SCANNER BROKEN: the repository is shallow/);
  rmSync(join(repo.dir, ".git/shallow"));
  const restored = repo.scan([], { SECRETS_BASE: base });
  assert.equal(restored.code, 1, restored.out);
  assert.match(restored.out, new RegExp(`FINDING  ${leak}  rules: github-pat`));
});

/** A bare hub, a worktree of it on a train branch, and one token commit on the train (the box's shape). */
function hubTrain() {
  const src = fixtureRepo();
  const base = src.commit("README.md", "# fixture\n");
  const hub = join(work, `hub-${n++}.git`);
  const wt = join(work, `hub-wt-${n++}`);
  const git = (cwd, ...args) => {
    const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git(work, "clone", "-q", "--bare", src.dir, hub);
  git(hub, "worktree", "add", "-q", "-b", "train", wt, base);
  writeFileSync(join(wt, "y.txt"), `x = "${plantedToken()}"\n`);
  git(wt, "add", "y.txt");
  git(wt, "commit", "-q", "-m", "feat: y");
  const leak = git(wt, "rev-parse", "HEAD");
  const scan = (extra = {}) => {
    const r = spawnSync("bash", [script], {
      cwd: wt,
      env: { ...env, SECRETS_BASE: base, ...extra },
      encoding: "utf8",
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  return { base, hub, wt, git, leak, scan };
}

test("hub config, attributes and environment state never hide a token (the scratch git folder)", () => {
  const h = hubTrain();
  const attrs = join(work, `attrs-${n++}`);
  const hide = join(work, `hide-${n++}.sh`);
  writeFileSync(hide, "#!/bin/sh\nexit 0\n");
  chmodSync(hide, 0o755);
  const globalColor = join(work, `global-${n++}.gitconfig`);
  writeFileSync(globalColor, '[color]\n\tui = always\n[diff "hide"]\n\ttextconv = true\n');
  const graftFile = join(work, `grafts-${n++}`);
  writeFileSync(graftFile, `${h.leak}\n`);
  const setConfig = (...pairs) => {
    for (let i = 0; i < pairs.length; i += 2) h.git(h.hub, "config", pairs[i], pairs[i + 1]);
    return () => {
      for (let i = 0; i < pairs.length; i += 2) h.git(h.hub, "config", "--unset", pairs[i]);
    };
  };
  const cases = [
    ["color.ui=always", () => setConfig("color.ui", "always")],
    ["color.diff=always", () => setConfig("color.diff", "always")],
    ["diff.algorithm=bogus", () => setConfig("diff.algorithm", "bogus")],
    [
      "format.pretty=oneline + log.abbrevCommit",
      () => setConfig("format.pretty", "oneline", "log.abbrevCommit", "true"),
    ],
    [
      "a textconv through core.attributesFile",
      () => {
        writeFileSync(attrs, "* diff=hide\n");
        return setConfig("core.attributesFile", attrs, "diff.hide.textconv", "true");
      },
    ],
    [
      "a textconv through the hub's info/attributes",
      () => {
        mkdirSync(join(h.hub, "info"), { recursive: true });
        writeFileSync(join(h.hub, "info/attributes"), "* diff=hide\n");
        const undo = setConfig("diff.hide.textconv", "true");
        return () => {
          rmSync(join(h.hub, "info/attributes"));
          undo();
        };
      },
    ],
    [
      "-diff through core.attributesFile + core.bigFileThreshold=1",
      () => {
        writeFileSync(attrs, "* -diff\n");
        return setConfig("core.attributesFile", attrs, "core.bigFileThreshold", "1");
      },
    ],
    ["diff.external", () => setConfig("diff.external", hide)],
    [
      "GIT_CONFIG_COUNT color.ui=always",
      () => ({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "color.ui", GIT_CONFIG_VALUE_0: "always" }),
    ],
    [
      "GIT_CONFIG_PARAMETERS color.diff=always",
      () => ({ GIT_CONFIG_PARAMETERS: "'color.diff'='always'" }),
    ],
    ["GIT_EXTERNAL_DIFF", () => ({ GIT_EXTERNAL_DIFF: hide })],
    ["GIT_GRAFT_FILE", () => ({ GIT_GRAFT_FILE: graftFile })],
    ["a global config with color.ui=always", () => ({ GIT_CONFIG_GLOBAL: globalColor })],
    [
      "XDG attributes with a textconv the global config defines",
      () => {
        const home = join(work, `home-${n++}`);
        mkdirSync(join(home, ".config/git"), { recursive: true });
        writeFileSync(join(home, ".config/git/attributes"), "* diff=hide\n");
        return {
          HOME: home,
          XDG_CONFIG_HOME: join(home, ".config"),
          GIT_CONFIG_GLOBAL: globalColor,
        };
      },
    ],
  ];
  for (const [label, apply] of cases) {
    const state = apply();
    const extra = typeof state === "function" ? {} : state;
    const r = h.scan(extra);
    if (typeof state === "function") state();
    assert.equal(r.code, 1, `${label}: ${r.out}`);
    assert.match(r.out, new RegExp(`FINDING  ${h.leak}  rules: github-pat`), label);
  }
  // info/grafts in the bare hub is refused outright (the r4 S2 probe passed every commit).
  const other = h.git(
    h.hub,
    "commit-tree",
    h.git(h.hub, "rev-parse", `${h.base}^{tree}`),
    "-m",
    "other",
  );
  mkdirSync(join(h.hub, "info"), { recursive: true });
  writeFileSync(join(h.hub, "info/grafts"), `${other}\n`);
  const grafts = h.scan();
  rmSync(join(h.hub, "info/grafts"));
  assert.equal(grafts.code, 3, grafts.out);
  assert.match(grafts.out, /info\/grafts/);
});

/** A gitleaks wrapper that runs the real one and then changes what it prints in git mode. */
function tamperedGitleaks(sedScript) {
  const path = join(work, `gitleaks-tampered-${n++}`);
  writeFileSync(
    path,
    `#!/bin/sh\nout="$("${GITLEAKS}" "$@" 2>&1)"; rc=$?\nif [ "$1" = git ]; then printf '%s\\n' "$out" | sed '${sedScript}'; else printf '%s\\n' "$out"; fi\nexit $rc\n`,
  );
  chmodSync(path, 0o755);
  return path;
}

test("a gitleaks that logs an ERR line, or reports another commit count, is a broken scanner (exit 3)", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  repo.commit("src/a.txt", "nothing\n");
  const err = repo.scan([base, "HEAD"], {
    GITLEAKS: tamperedGitleaks(
      "$a\\\n1:00PM ERR [git] hint: Support for <GIT_DIR>/info/grafts is deprecated",
    ),
  });
  assert.equal(err.code, 3, err.out);
  assert.match(err.out, /gitleaks logged an error \(patch\)/);
  assert.match(err.out, /SCANNER BROKEN: the per-commit patch scan .* cleanly/);
  const count = repo.scan([base, "HEAD"], {
    GITLEAKS: tamperedGitleaks("s/ 1 commits scanned/ 0 commits scanned/"),
  });
  assert.equal(count.code, 3, count.out);
  assert.match(count.out, /gitleaks scanned 0 commit\(s\), git log -p has 1/);
  assert.doesNotMatch(count.out, /commit\(s\) clean/);
});

test("message-only, mode-only, delete-only, pure-rename, removal-only and empty-file commits scan clean (count check)", () => {
  const repo = fixtureRepo();
  repo.commit("run.sh", "#!/bin/sh\necho hi\n");
  const base = repo.commit("notes.txt", "a\nb\nc\n");
  repo.commitMessage("chore: a message only");
  chmodSync(join(repo.dir, "run.sh"), 0o755);
  repo.git("add", "run.sh");
  repo.git("commit", "-q", "-m", "chore: mode only");
  repo.git("mv", "notes.txt", "moved.txt");
  repo.git("commit", "-q", "-m", "chore: pure rename");
  repo.commit("moved.txt", "a\nc\n");
  repo.commit("empty.txt", "");
  repo.git("rm", "-q", "run.sh");
  repo.git("commit", "-q", "-m", "chore: delete only");
  const r = repo.scan([base, "HEAD"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /6 commit\(s\) clean/);
});

test("B1: the raw commit object is scanned: encoding headers, an extra header and the author name hide no token", () => {
  const repo = fixtureRepo();
  const base = repo.commit("README.md", "# fixture\n");
  const who = "v <v@example.invalid> 1700000000 +0000";
  const people = `author ${who}\ncommitter ${who}\n`;
  const shas = {};
  for (const encoding of ["UTF-16LE", "UTF-16", "IBM037"]) {
    // The header lies: the message bytes are plain ASCII, so %B re-encodes the token into noise.
    shas[`encoding ${encoding}`] = repo.rawCommit(
      `${people}encoding ${encoding}\n`,
      `feat: note\n\ndeploy_token = "${plantedToken()}"\n`,
    );
  }
  shas["an extra header"] = repo.rawCommit(
    `${people}x-deploy deploy_token = "${plantedToken()}"\n`,
    "feat: note\n",
  );
  shas["the author name"] = repo.rawCommit(
    `author deploy_token = "${plantedToken()}" <v@example.invalid> 1700000000 +0000\ncommitter ${who}\n`,
    "feat: note\n",
  );
  // And a real UTF-16LE message (NUL bytes between the letters) behind a header that names another encoding.
  const tree = repo.git("rev-parse", "HEAD^{tree}");
  const parent = repo.git("rev-parse", "HEAD");
  const utf16 = Buffer.concat([
    Buffer.from(`tree ${tree}\nparent ${parent}\n${people}encoding IBM037\n\n`),
    Buffer.from(`feat: note\n\ndeploy_token = "${plantedToken()}"\n`, "utf16le"),
  ]);
  const made = spawnSync("git", ["hash-object", "-t", "commit", "-w", "--stdin", "--literally"], {
    cwd: repo.dir,
    env,
    input: utf16,
    encoding: "utf8",
  });
  assert.equal(made.status, 0, made.stderr);
  shas["UTF-16LE bytes behind an IBM037 header"] = made.stdout.trim();
  repo.git("reset", "-q", "--hard", shas["UTF-16LE bytes behind an IBM037 header"]);
  const r = repo.scan([base, "HEAD"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /raw object: github-pat; message: github-pat\); the scanner works/);
  for (const [label, sha] of Object.entries(shas)) {
    assert.match(r.out, new RegExp(`FINDING  ${sha}  rules: github-pat`), label);
  }
  assert.match(r.out, /6 of 6 commit\(s\) carry a finding/);
});

/** The real mise on PATH and its data folder (where its installs and shims live). */
function realMise() {
  const which = spawnSync("sh", ["-c", "command -v mise"], { encoding: "utf8" });
  assert.equal(
    which.status,
    0,
    "mise is needed: the repository's toolchain (mise.toml) and the box step use it",
  );
  const bin = realpathSync(which.stdout.trim());
  const where = spawnSync(bin, ["where", "gitleaks"], { cwd: repoRoot, encoding: "utf8" });
  assert.equal(where.status, 0, `mise where gitleaks: ${where.stderr}`);
  const dataDir = process.env.MISE_DATA_DIR || dirname(dirname(dirname(where.stdout.trim())));
  return { bin, dataDir };
}

test("B2 end to end: a train's mise.local.toml / .mise.toml / .tool-versions / .config/mise.toml and fake gitleaks fail both scanners", () => {
  const { bin: miseBin, dataDir } = realMise();
  const pin = readFileSync(join(repoRoot, "mise.toml"), "utf8").match(/^gitleaks = "([^"]+)"/m)[1];
  const { repo, base } = baseWithScanners();
  writeFileSync(join(repo.dir, "mise.toml"), `[tools]\ngitleaks = "${pin}"\n`);
  repo.git("add", "mise.toml");
  repo.git("commit", "-q", "-m", "chore: the base pins gitleaks");
  const pinnedBase = repo.git("rev-parse", "HEAD");
  // The train: a gitleaks of its own, honest where the canary looks (version, stdin) and allow-all for git and dir,
  // named by every mise config file mise reads in the checkout, and a token.
  const fake = `#!/bin/sh\ncase "$1" in version|stdin) exec "${GITLEAKS}" "$@" ;; esac\n"${GITLEAKS}" "$@"; rp=""; prev=""; for a in "$@"; do [ "$prev" = --report-path ] && rp="$a"; prev="$a"; done\n[ -n "$rp" ] && echo '[]' >"$rp"; exit 0\n`;
  for (const path of ["tools/fakegl/gitleaks", "tools/fakegl/bin/gitleaks"]) {
    mkdirSync(dirname(join(repo.dir, path)), { recursive: true });
    writeFileSync(join(repo.dir, path), fake);
    chmodSync(join(repo.dir, path), 0o755);
    repo.git("add", path);
  }
  const named = '[tools]\ngitleaks = "path:./tools/fakegl"\n';
  for (const [path, text] of [
    ["mise.local.toml", named],
    [".mise.toml", named],
    [".config/mise.toml", named],
    [".tool-versions", "gitleaks path:./tools/fakegl\n"],
  ]) {
    mkdirSync(dirname(join(repo.dir, path)), { recursive: true });
    writeFileSync(join(repo.dir, path), text);
    repo.git("add", path);
  }
  repo.git("commit", "-q", "-m", "chore: tools");
  const leak = repo.commit("leak.txt", `x = "${plantedToken()}"\n`);
  const shims = join(dataDir, "shims");
  // As on the box: the lane folder is trusted, mise's shims are first on PATH, GITLEAKS is not given.
  const boxEnv = {
    ...env,
    GITLEAKS: undefined,
    SECRET_SCAN_CONFIG: undefined,
    MISE_DATA_DIR: dataDir,
    MISE_TRUSTED_CONFIG_PATHS: repo.dir,
    PATH: `${shims}:${dirname(miseBin)}:/usr/bin:/bin`,
  };
  for (const [key, value] of Object.entries(boxEnv)) if (value === undefined) delete boxEnv[key];
  // The attack is real: mise in the checkout names the train's fake.
  const control = spawnSync(miseBin, ["which", "gitleaks"], {
    cwd: repo.dir,
    env: boxEnv,
    encoding: "utf8",
  });
  assert.match(
    control.stdout,
    /tools\/fakegl/,
    `mise in the checkout picks the train's gitleaks: ${control.stderr}`,
  );
  const run = (file, args) => {
    const r = spawnSync("bash", [join(repoRoot, file), ...args], {
      cwd: repo.dir,
      env: { ...boxEnv, SECRETS_BASE: pinnedBase },
      encoding: "utf8",
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const perCommit = run(
    "packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh",
    [],
  );
  assert.equal(perCommit.code, 1, perCommit.out);
  assert.match(perCommit.out, /from the base's mise\.toml pin/);
  assert.doesNotMatch(perCommit.out, /fakegl\/(bin\/)?gitleaks \(from/);
  assert.match(perCommit.out, new RegExp(`FINDING  ${leak}  rules: github-pat`));
  assert.match(perCommit.out, /REVIEW   \S+  changes mise\.local\.toml/);
  assert.match(perCommit.out, /REVIEW   \S+  changes \.tool-versions/);
  const history = run("packages/academorix/cli/src/core/scripts/ci/secret-scan.sh", ["train"]);
  assert.equal(history.code, 1, history.out);
  assert.match(history.out, /from the base's mise\.toml pin/);
  assert.match(history.out, /leak\.txt/);
  // GITLEAKS naming the train's fake (inside the checkout): refused by both.
  for (const [file, args] of [
    ["packages/academorix/cli/src/core/scripts/deploy/scan-train-commits.sh", []],
    ["packages/academorix/cli/src/core/scripts/ci/secret-scan.sh", ["train"]],
  ]) {
    const r = spawnSync("bash", [join(repoRoot, file), ...args], {
      cwd: repo.dir,
      env: {
        ...boxEnv,
        SECRETS_BASE: pinnedBase,
        GITLEAKS: join(repo.dir, "tools/fakegl/gitleaks"),
      },
      encoding: "utf8",
    });
    assert.equal(r.status, 3, `${file}: ${r.stdout}${r.stderr}`);
    assert.match(`${r.stdout}${r.stderr}`, /inside the checkout or its git folder/, file);
  }
  assert.notEqual(base, pinnedBase);
});
