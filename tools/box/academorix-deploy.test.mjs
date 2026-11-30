// node --test tools/box/academorix-deploy.test.mjs  (deploy split, ACA-2928; Linux, like the deploy tool: needs flock,
// GNU stat and GNU date)
//
// Runs the box deploy tool against a throwaway hub, state folder, /etc folder and library folder (the tool's box
// constants are rewritten). The frontends wrapper it hands a front-end target to is a STUB that only records how it was
// started: nothing is checked out, built, read from Infisical or deployed, and no Encore or Cloudflare call is made.
// Only the front-end modes are run here (the backend modes need an Encore login and are never started).
// Proves the deploy split (owner yes "split", FIG-88, 30 Nov 2026):
//   - staging target frontends-only runs WITHOUT a matching staging backend, still needs quickcheck-ok for that exact
//     sha, warns when the front ends are ahead of (or off the line of) the deployed backend and writes one AUDIT line;
//   - staging-autodeploy can never select it: its launch/staging-auto-* branches never count and a running autodeploy
//     (its lock held) refuses it;
//   - frontends-only is refused for production;
//   - production edge-maintenance (the edge Worker alone) needs the owner's GitHub Environment approval marker, valid,
//     fresh and used once; every other production front-end target stays locked to its backend version.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const TOOL_SRC = join(here, "academorix-deploy");

let tmp;
let tool;
let paths;
const sha = {};

const gitEnv = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};
function git(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: gitEnv });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

const REGION = (region) =>
  `export const BUCKET_REGION = {\n  "staging-gcp": "europe-west1",\n  "production-gcp": "${region}",\n};\n`;

before(() => {
  tmp = mkdtempSync(join(tmpdir(), "academorix-deploy-split-"));
  paths = {
    hub: join(tmp, "hub.git"),
    src: join(tmp, "src"),
    state: join(tmp, "state"),
    lib: join(tmp, "lib"),
    etc: join(tmp, "etc"),
    home: join(tmp, "home"),
    calls: join(tmp, "wrapper-calls.log"),
  };
  for (const d of [paths.src, paths.state, paths.lib, paths.etc, paths.home])
    mkdirSync(d, { recursive: true });

  // The fixture history:
  //   base ── one ── two          launch/staging-fe-test = one, launch/prod-test = two
  //     ├── auto                  launch/staging-auto-<sha> (what staging-autodeploy rolls)
  //     ├── side                  the "backend on another line" case
  //     └── noregion              launch/prod-noregion: production-gcp is not me-central1
  const repo = paths.src;
  mkdirSync(join(repo, "services/platform/files"), { recursive: true });
  const commit = (msg, region = "me-central1") => {
    writeFileSync(join(repo, "services/platform/files/scan-gcp.ts"), REGION(region));
    writeFileSync(join(repo, "marker.txt"), `${msg}\n`);
    git(repo, "add", "-A");
    git(repo, "commit", "--quiet", "--no-gpg-sign", "-m", msg);
    return git(repo, "rev-parse", "HEAD");
  };
  git(repo, "init", "--quiet", "--initial-branch=main");
  sha.base = commit("base");
  sha.one = commit("one");
  sha.two = commit("two");
  git(repo, "checkout", "--quiet", "-b", "auto", sha.base);
  sha.auto = commit("auto");
  git(repo, "checkout", "--quiet", "-b", "side", sha.base);
  sha.side = commit("side");
  git(repo, "checkout", "--quiet", "-b", "noregion", sha.base);
  sha.noregion = commit("noregion", "us-central1");
  git(tmp, "init", "--quiet", "--bare", paths.hub);
  for (const [ref, at] of [
    ["launch/staging-fe-test", sha.one],
    ["launch/prod-test", sha.two],
    [`launch/staging-auto-${sha.auto.slice(0, 10)}`, sha.auto],
    ["launch/side-test", sha.side],
    ["launch/prod-noregion", sha.noregion],
  ])
    git(repo, "push", "--quiet", paths.hub, `${at}:refs/heads/${ref}`);

  // The stub frontends wrapper: records FE_ENV and its arguments, nothing else.
  writeFileSync(
    join(paths.lib, "academorix-deploy-frontends"),
    `#!/usr/bin/env bash\nprintf 'FE_ENV=%s %s\\n' "\${FE_ENV:-unset}" "$*" >> ${paths.calls}\nexit 0\n`,
  );
  chmodSync(join(paths.lib, "academorix-deploy-frontends"), 0o755);

  // The tool under test: only its box constants change.
  const src = readFileSync(TOOL_SRC, "utf8");
  const block = /# --- box constants[^\n]*\n[\s\S]*?# --- end of box constants ---\n/;
  assert.match(src, block, "the tool keeps its box constants block");
  const rewritten = src.replace(
    block,
    [`H=${paths.hub}`, `STATE=${paths.state}`, `LIB=${paths.lib}`, `ETC=${paths.etc}`, ""].join(
      "\n",
    ),
  );
  assert.notEqual(rewritten, src);
  // Every box path the tool uses comes from the block: no code line names one of its own.
  assert.doesNotMatch(
    rewritten,
    /^(?!\s*#).*(\/work\/state|\/work\/git|\/usr\/local\/lib\/academorix-deploy|\/etc\/academorix-deploy)/m,
  );
  tool = join(tmp, "academorix-deploy");
  writeFileSync(tool, rewritten);
  chmodSync(tool, 0o755);
});

after(() => rmSync(tmp, { recursive: true, force: true }));

const LOG = () => join(paths.state, "deploy", "staging.log");
const T = "2026-11-30T20:00:00Z academorix-deploy";
// A deploy log holding successful backend rollouts: [sha, encoreEnv] pairs, in order.
function backends(...rolls) {
  mkdirSync(join(paths.state, "deploy"), { recursive: true });
  const lines = rolls.flatMap(([s, env]) => [
    `${T} ROLLOUT start ${s} -> ${env} (frontends test fixture)`,
    `${T} ROLLOUT end ${s} rc=0`,
  ]);
  writeFileSync(LOG(), lines.length ? `${lines.join("\n")}\n` : "");
}
function quickcheck(...shas) {
  rmSync(join(paths.state, "quickcheck-ok"), { recursive: true, force: true });
  mkdirSync(join(paths.state, "quickcheck-ok"), { recursive: true });
  for (const s of shas)
    writeFileSync(join(paths.state, "quickcheck-ok", s), "quick checks passed (fixture)\n");
}
const APPROVAL_DIR = () => join(paths.state, "deploy-approvals", "production");
const isoAgo = (seconds) =>
  new Date(Date.now() - seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
function approval({ at = sha.two, fields = {}, extra = [], mode = 0o644, text = null } = {}) {
  rmSync(join(paths.state, "deploy-approvals"), { recursive: true, force: true });
  mkdirSync(APPROVAL_DIR(), { recursive: true });
  const f = join(APPROVAL_DIR(), `${at}.edge-maintenance`);
  const all = {
    environment: "production",
    target: "edge-maintenance",
    sha: at,
    issue: "4242",
    approver: "owner-login",
    approved_at: isoAgo(600),
    ...fields,
  };
  const body =
    text ??
    `${Object.entries(all)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => `${k}=${v}`)
      .concat(extra)
      .join("\n")}\n`;
  writeFileSync(f, body);
  chmodSync(f, mode);
  return f;
}
function approvers(text = "# PRODUCTION_APPROVERS\nOwner-Login\nsecond-approver\n") {
  rmSync(join(paths.etc, "production-approvers"), { force: true });
  if (text !== null) writeFileSync(join(paths.etc, "production-approvers"), text);
}

// Runs the tool as `sudo -u academorix-deploy academorix-deploy <mode> <sha> <target> [--dry-run]` would.
// autodeployRunning: staging-autodeploy holds its lock (a background flock) while the tool runs.
function run(
  mode,
  at,
  target,
  { dry = false, autodeployRunning = false, sudoUser = "lukas" } = {},
) {
  writeFileSync(paths.calls, "");
  const logBefore = existsSync(LOG()) ? readFileSync(LOG(), "utf8") : "";
  const args = [mode, at, ...(target ? [target] : []), ...(dry ? ["--dry-run"] : [])];
  const autoLock = join(paths.state, "staging-autodeploy.lock");
  writeFileSync(autoLock, "");
  const script = autodeployRunning
    ? 'flock -x "$AUTOLOCK" sleep 1.5 & sleep 0.4; bash "$TOOL" "$@"; rc=$?; wait; exit $rc'
    : 'exec bash "$TOOL" "$@"';
  const r = spawnSync("bash", ["-c", script, "x", ...args], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: paths.home,
      LANG: "C.UTF-8",
      TOOL: tool,
      AUTOLOCK: autoLock,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      ...(sudoUser ? { SUDO_USER: sudoUser } : {}),
    },
  });
  const log = readFileSync(LOG(), "utf8");
  const added = log.slice(logBefore.length);
  const lines = added
    .split("\n")
    .map((l) => /^\d{4}-\d\d-\d\dT[\d:]+Z \S+ (.*)$/.exec(l))
    .filter(Boolean)
    .map((m) => m[1]);
  return {
    rc: r.status,
    out: r.stdout + r.stderr,
    lines,
    calls: readFileSync(paths.calls, "utf8"),
  };
}
function refused(r, re) {
  assert.equal(r.rc, 1, r.out);
  assert.ok(
    r.lines.some((l) => l.startsWith("REFUSED") && re.test(l)),
    `expected a REFUSED line matching ${re}:\n${r.lines.join("\n")}`,
  );
  assert.equal(r.calls, "", "nothing handed to the frontends wrapper");
}

// --- staging: frontends-only --------------------------------------------------------------------------------------

test("frontends-only is refused without quickcheck-ok for that exact sha", () => {
  backends([sha.base, "staging-gcp"]);
  quickcheck(sha.two); // another sha's pass does not count
  refused(
    run("frontends-staging-launch", sha.one, "frontends-only"),
    /no quick-check pass recorded for/,
  );
  quickcheck();
  refused(
    run("frontends-staging-launch", sha.one, "frontends-only", { dry: true }),
    /no quick-check pass recorded for/,
  );
});

test("frontends-only is refused for production, before any other gate (even with a quick check and an approval)", () => {
  backends([sha.base, "production-gcp"]);
  quickcheck(sha.two);
  approvers();
  approval({ at: sha.two, fields: { target: "frontends-only" } });
  for (const dry of [false, true]) {
    const r = run("frontends-production-launch", sha.two, "frontends-only", { dry });
    refused(
      r,
      /frontends-only is staging only: production front ends stay locked to their backend version/,
    );
    assert.equal(r.lines.length, 1, r.lines.join("\n"));
  }
});

test("frontends-only, staging: runs without a matching backend, warns that the front ends are ahead, writes one AUDIT line", () => {
  backends([sha.base, "staging-gcp"], [sha.one, "production-gcp"]); // production's rollouts never count for staging
  quickcheck(sha.one);
  const r = run("frontends-staging-launch", sha.one, "frontends-only");
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=staging ${sha.one} frontends-only\n`);
  assert.match(
    r.lines[0],
    new RegExp(`^GATES OK frontends-staging-launch ${sha.one} \\(branch launch/staging-fe-test;`),
  );
  assert.ok(
    r.lines.includes(
      `FRONTENDS-ONLY WARNING front ends at ${sha.one} are ahead of the staging-gcp backend ${sha.base} by 1 commits; screens may call API routes the backend does not serve yet`,
    ),
    r.lines.join("\n"),
  );
  const audit = r.lines.filter((l) => l.startsWith("AUDIT "));
  assert.deepEqual(audit, [
    `AUDIT deploy-split target=frontends-only env=staging-gcp sha=${sha.one} by=lukas branch=launch/staging-fe-test backend=${sha.base} quickcheck=${join(paths.state, "quickcheck-ok", sha.one)}`,
  ]);
  assert.ok(!r.lines.some((l) => l.startsWith("BACKEND OK")), "no backend-match claim");
  // The audit line carries the time and the user of every deploy log line.
  const raw = readFileSync(LOG(), "utf8")
    .split("\n")
    .find((l) => l.includes("AUDIT deploy-split target=frontends-only"));
  assert.match(raw, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \S+ AUDIT /);
});

test("frontends-only: the warning names no backend, a matching backend, or a backend on another line", () => {
  quickcheck(sha.one);
  backends();
  let r = run("frontends-staging-launch", sha.one, "frontends-only");
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) =>
      l.startsWith("FRONTENDS-ONLY WARNING no successful staging-gcp backend rollout is recorded"),
    ),
    r.lines.join("\n"),
  );
  assert.ok(r.lines.some((l) => / backend=none /.test(l)));

  backends([sha.one, "staging-gcp"]);
  r = run("frontends-staging-launch", sha.one, "frontends-only");
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.includes(`FRONTENDS-ONLY backend staging-gcp is at ${sha.one} (no skew)`),
    r.lines.join("\n"),
  );
  assert.ok(!r.lines.some((l) => /WARNING/.test(l)));

  backends([sha.side, "staging-gcp"]);
  r = run("frontends-staging-launch", sha.one, "frontends-only");
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) =>
      l.startsWith(
        `FRONTENDS-ONLY WARNING front ends at ${sha.one} are not a descendant of the staging-gcp backend ${sha.side}`,
      ),
    ),
    r.lines.join("\n"),
  );
});

test("frontends-only: a dry run passes --dry-run on and still writes the warning and the audit line", () => {
  backends([sha.base, "staging-gcp"]);
  quickcheck(sha.one);
  const r = run("frontends-staging-launch", sha.one, "frontends-only", { dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=staging ${sha.one} frontends-only --dry-run\n`);
  assert.ok(r.lines.some((l) => l.startsWith("AUDIT deploy-split target=frontends-only")));
});

test("frontends-only: the audit names who sudo ran the tool for, sanitised; without sudo, the user itself", () => {
  backends([sha.base, "staging-gcp"]);
  quickcheck(sha.one);
  let r = run("frontends-staging-launch", sha.one, "frontends-only", {
    sudoUser: "idris; rm -rf /",
  });
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.some((l) => / by=idrisrm-rf /.test(l)),
    r.lines.join("\n"),
  );
  r = run("frontends-staging-launch", sha.one, "frontends-only", { sudoUser: "" });
  assert.equal(r.rc, 0, r.out);
  const me = spawnSync("id", ["-un"], { encoding: "utf8" }).stdout.trim();
  assert.ok(
    r.lines.some((l) => l.includes(` by=${me} `)),
    r.lines.join("\n"),
  );
});

// --- staging-autodeploy never selects frontends-only --------------------------------------------------------------

test("autodeploy never picks frontends-only: its launch/staging-auto-* branch never counts", () => {
  backends([sha.base, "staging-gcp"]);
  quickcheck(sha.auto);
  for (const dry of [false, true])
    refused(
      run("frontends-staging-launch", sha.auto, "frontends-only", { dry }),
      /frontends-only is a manual target: \S+ is not the tip of a hand-made hub branch launch\/\* \(staging-autodeploy's launch\/staging-auto-\* never counts\)/,
    );
});

test("autodeploy never picks frontends-only: refused while staging-autodeploy runs (its lock held)", () => {
  backends([sha.base, "staging-gcp"]);
  quickcheck(sha.one);
  refused(
    run("frontends-staging-launch", sha.one, "frontends-only", { autodeployRunning: true }),
    /staging-autodeploy is running \(its lock \S+ is held\); the autodeploy never deploys frontends-only/,
  );
  // Once the autodeploy is done, the same manual call goes through.
  assert.equal(run("frontends-staging-launch", sha.one, "frontends-only").rc, 0);
});

test("the autodeploy's own path is unchanged: all on a staging-auto branch needs, and passes with, a matching backend", () => {
  quickcheck(sha.auto);
  backends([sha.base, "staging-gcp"]);
  refused(
    run("frontends-staging-launch", sha.auto, "all", { autodeployRunning: true }),
    /backend for staging-gcp is not at \S+ \(last rollout \S+ rc=0; last successful \S+\); run the backend first/,
  );
  backends([sha.auto, "staging-gcp"]);
  const r = run("frontends-staging-launch", sha.auto, "all", { autodeployRunning: true });
  assert.equal(r.rc, 0, r.out);
  assert.ok(
    r.lines.includes(`BACKEND OK staging-gcp last successful rollout = ${sha.auto}`),
    r.lines.join("\n"),
  );
  assert.equal(r.calls, `FE_ENV=staging ${sha.auto} all\n`);
  assert.ok(!r.lines.some((l) => /AUDIT|FRONTENDS-ONLY/.test(l)));
});

test("every other staging front-end target keeps the backend match", () => {
  backends([sha.base, "staging-gcp"]);
  quickcheck(sha.one);
  for (const target of ["all", "sites", "edge", "everything", "seed"])
    refused(run("frontends-staging-launch", sha.one, target), /backend for staging-gcp is not at/);
});

test("edge-maintenance is refused on staging", () => {
  backends([sha.base, "staging-gcp"]);
  quickcheck(sha.one);
  refused(
    run("frontends-staging-launch", sha.one, "edge-maintenance"),
    /edge-maintenance is production only/,
  );
});

// --- production: edge-maintenance ---------------------------------------------------------------------------------

test("edge-maintenance is refused without the owner's approval marker", () => {
  backends([sha.base, "production-gcp"]);
  quickcheck(sha.two);
  approvers();
  rmSync(join(paths.state, "deploy-approvals"), { recursive: true, force: true });
  for (const dry of [false, true])
    refused(
      run("frontends-production-launch", sha.two, "edge-maintenance", { dry }),
      /edge-maintenance needs the owner's GitHub Environment approval marker \S+\.edge-maintenance .*none found/,
    );
  // A marker for another sha does not count.
  approval({ at: sha.one });
  refused(run("frontends-production-launch", sha.two, "edge-maintenance"), /none found/);
});

test("edge-maintenance with a valid approval: the edge alone, no backend match, the approval consumed once, audited", () => {
  backends([sha.base, "production-gcp"]);
  quickcheck(sha.two);
  approvers();
  approval({ fields: { issue: "777" } });
  const r = run("frontends-production-launch", sha.two, "edge-maintenance");
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=prod ${sha.two} edge-maintenance\n`);
  assert.ok(
    r.lines.includes("PRODUCTION region check: production-gcp = me-central1 (Doha) OK"),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.some((l) =>
      new RegExp(
        `^EDGE-MAINTENANCE APPROVAL consumed issue=#777 approver=owner-login approved_at=\\S+ sha=${sha.two}$`,
      ).test(l),
    ),
    r.lines.join("\n"),
  );
  assert.ok(
    r.lines.includes(
      `AUDIT deploy-split target=edge-maintenance env=production-gcp sha=${sha.two} by=lukas branch=launch/prod-test backend=${sha.base} worker=academorix-edge`,
    ),
    r.lines.join("\n"),
  );
  assert.ok(!r.lines.some((l) => l.startsWith("BACKEND OK")));
  // One /approve deploys once.
  refused(
    run("frontends-production-launch", sha.two, "edge-maintenance"),
    /approval issue #777 was already used for an edge-maintenance deploy; one \/approve deploys once/,
  );
});

test("edge-maintenance: a dry run checks the approval and consumes nothing", () => {
  backends([sha.base, "production-gcp"]);
  quickcheck(sha.two);
  approvers();
  approval({ fields: { issue: "778" } });
  let r = run("frontends-production-launch", sha.two, "edge-maintenance", { dry: true });
  assert.equal(r.rc, 0, r.out);
  assert.equal(r.calls, `FE_ENV=prod ${sha.two} edge-maintenance --dry-run\n`);
  assert.ok(
    r.lines.some((l) =>
      /^EDGE-MAINTENANCE APPROVAL ok issue=#778 .*\(dry run: not consumed\)$/.test(l),
    ),
    r.lines.join("\n"),
  );
  r = run("frontends-production-launch", sha.two, "edge-maintenance");
  assert.equal(r.rc, 0, r.out);
  assert.ok(r.lines.some((l) => l.startsWith("EDGE-MAINTENANCE APPROVAL consumed issue=#778 ")));
});

test("edge-maintenance: a wrong, stale, open or malformed approval marker is refused", () => {
  backends([sha.base, "production-gcp"]);
  quickcheck(sha.two);
  approvers();
  let issue = 900;
  const bad = (opts, re) => {
    issue += 1;
    approval({ ...opts, fields: { issue: String(issue), ...opts.fields } });
    refused(run("frontends-production-launch", sha.two, "edge-maintenance"), re);
  };
  bad({ fields: { environment: "staging" } }, /environment is 'staging', not production/);
  bad({ fields: { target: "all" } }, /target is 'all', not edge-maintenance/);
  bad({ fields: { sha: sha.one } }, /sha is '[0-9a-f]{40}', not [0-9a-f]{40}/);
  bad({ fields: { issue: "0" } }, /issue '0' is not an issue number/);
  bad({ fields: { approver: "someone-else" } }, /someone-else is not a production approver/);
  bad({ fields: { approver: "bad/login" } }, /approver 'bad\/login' is not a GitHub login/);
  bad(
    { fields: { approved_at: isoAgo(7 * 3600) } },
    /is older than 6 hours; ask for a new \/approve/,
  );
  bad({ fields: { approved_at: isoAgo(-3600) } }, /is in the future/);
  bad(
    { fields: { approved_at: "yesterday" } },
    /approved_at 'yesterday' is not YYYY-MM-DDTHH:MM:SSZ/,
  );
  bad({ fields: { approver: null } }, /approver '' is not a GitHub login/);
  bad({ extra: ["note=please"] }, /unknown key 'note'/);
  bad({ extra: ["issue=1"] }, /names issue twice/);
  bad({ extra: ["this is not a key value line"] }, /line \d+ is not key=value/);
  bad({ mode: 0o666 }, /is writable by other users \(mode 666\)/);
  bad({ mode: 0o664 }, /is writable by other users \(mode 664\)/);
  // A symlink to a valid marker is not a marker.
  const real = approval({ at: sha.one, fields: { sha: sha.two, issue: "999" } });
  symlinkSync(real, join(APPROVAL_DIR(), `${sha.two}.edge-maintenance`));
  refused(run("frontends-production-launch", sha.two, "edge-maintenance"), /is not a regular file/);
});

test("edge-maintenance: no approver list refuses (fail closed); the list is case-blind and ignores comments", () => {
  backends([sha.base, "production-gcp"]);
  quickcheck(sha.two);
  approvers(null);
  approval({ fields: { issue: "1001" } });
  refused(
    run("frontends-production-launch", sha.two, "edge-maintenance"),
    /no production approver list/,
  );
  approvers("# owner-login (commented out)\n");
  refused(
    run("frontends-production-launch", sha.two, "edge-maintenance"),
    /owner-login is not a production approver/,
  );
  approvers("  OWNER-LOGIN   # the owner\n");
  assert.equal(run("frontends-production-launch", sha.two, "edge-maintenance").rc, 0);
});

test("edge-maintenance keeps every other production gate: launch tip, quick check, Doha region", () => {
  backends([sha.base, "production-gcp"]);
  approvers();
  quickcheck();
  approval({ fields: { issue: "1101" } });
  refused(
    run("frontends-production-launch", sha.two, "edge-maintenance"),
    /no quick-check pass recorded/,
  );
  quickcheck(sha.two, sha.base, sha.noregion);
  approval({ at: sha.base, fields: { issue: "1102" } });
  refused(
    run("frontends-production-launch", sha.base, "edge-maintenance"),
    /is not the tip of any hub branch launch\/\*/,
  );
  approval({ at: sha.noregion, fields: { issue: "1103" } });
  refused(
    run("frontends-production-launch", sha.noregion, "edge-maintenance"),
    /production-gcp region at \S+ is 'us-central1', not me-central1/,
  );
});

test("every other production front end stays locked to its backend version, approval marker or not", () => {
  backends([sha.base, "production-gcp"], [sha.two, "staging-gcp"]); // staging's rollout never counts for production
  quickcheck(sha.two);
  approvers();
  for (const target of ["all", "sites", "edge"]) {
    approval({ fields: { issue: "1201", target: "edge-maintenance" } });
    refused(
      run("frontends-production-launch", sha.two, target),
      /backend for production-gcp is not at \S+ \(last rollout \S+ rc=0; last successful \S+\); run the backend first/,
    );
  }
  // ... and they still run once the backend is at the sha (unchanged behaviour).
  backends([sha.two, "production-gcp"]);
  const r = run("frontends-production-launch", sha.two, "edge");
  assert.equal(r.rc, 0, r.out);
  assert.ok(r.lines.includes(`BACKEND OK production-gcp last successful rollout = ${sha.two}`));
  assert.equal(r.calls, `FE_ENV=prod ${sha.two} edge\n`);
});

test("a frontends mode without a target still never falls through to a backend rollout", () => {
  backends();
  refused(
    run("frontends-staging-launch", sha.one, ""),
    /needs a target \(.*frontends-only\|edge-maintenance\)/,
  );
});
