// The roll ledger writer (ACA-2851 r3) with fakes only: a throwaway git repository and a fake environment answering
// /health and POST /internal/deploy/rolls. No real environment, token or database.
//
// Threat model under test: a record is written only after the roll serves (a roll that did not finish writes
// nothing); the token travels only in X-Deploy-Guard-Token of the POST and is never printed or an argument; a record
// for this deploy that already exists with other content is reported loudly (exit 1); every deploy path runs the
// writer only after Encore reported the roll succeeded, and none lets it fail or undo the roll.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { LEDGER_PATH, TOKEN_HEADER } from "../../src/core/scripts/check/migration-deploy-guard.mjs";
import {
  makeGit,
  rollDigest,
  treeDigest,
} from "../../src/core/scripts/check/migration-order-lib.mjs";
import { main, POST_TRIES, recordOf } from "../../src/core/scripts/check/migration-roll-ledger.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../../../..");
const temps = [];
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const FAKE_TOKEN = "fake-deploy-guard-token-for-tests-0123456789";
const ENV = "staging-gcp";
const BASE = `https://${ENV}-academorix-xt52.encr.app`;
const GIT_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "ledger-writer-"));
  temps.push(dir);
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: GIT_ENV });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const put = (path, body) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  git("init", "-q", "-b", "main");
  put(
    "services/care/safety/src/database/database.ts",
    'export const db = new SQLDatabase("safety", { migrations: "./migrations" });\n',
  );
  put("services/care/safety/src/database/migrations/1_init.up.sql", "-- one\n");
  put(
    "services/care/safety/src/database/migrations/1_init.down.sql",
    "-- down files are not Encore's to run on deploy\n",
  );
  put("services/care/safety/src/database/migrations/2_two.up.sql", "-- two\n");
  put(
    "services/academorix/marketing/src/database/database.ts",
    'export const db = new SQLDatabase("marketing", { migrations: "./migrations" });\n',
  );
  put("services/academorix/marketing/src/database/migrations/50_m.up.sql", "-- fifty\n");
  git("add", "-A");
  git("commit", "-q", "-m", "release");
  return { dir, sha: git("rev-parse", "HEAD"), reader: makeGit({ cwd: dir }) };
}

/** A fake environment: /health reports `serving` (a list: one answer per call, the last repeats), POST answers `posts`. */
function env({ serving, posts }) {
  const calls = [];
  let h = 0;
  let p = 0;
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/health")) {
      const rev = serving[Math.min(h++, serving.length - 1)];
      return { ok: true, status: 200, json: async () => ({ ok: true, revision: rev }) };
    }
    if (url === `${BASE}${LEDGER_PATH}`) {
      const a = posts[Math.min(p++, posts.length - 1)];
      return { ok: a.status === 200, status: a.status, json: async () => a.body };
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetch, calls };
}

const sha = (text) => createHash("sha256").update(text, "utf8").digest("hex");

async function run(fx, e, { args = [], vars = { DEPLOY_GUARD_TOKEN: FAKE_TOKEN } } = {}) {
  const sleeps = [];
  const out = await main(
    ["--env", ENV, "--release", fx.sha, "--writer", "ci", "--wait-seconds", "0", ...args],
    {
      env: vars,
      fetch: e.fetch,
      git: fx.reader,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    },
  );
  return { ...out, text: out.lines.join("\n"), sleeps };
}

test("the record: every database the release declares, its up files only, each with the SHA-256 of its contents", () => {
  const fx = fixture();
  const { body, digest } = recordOf(fx.reader, ENV, fx.sha, "box");
  assert.deepEqual(body, {
    env: ENV,
    sha: fx.sha,
    writer: "box",
    databases: [
      { name: "marketing", files: [{ file: "50_m.up.sql", sha256: sha("-- fifty\n") }] },
      {
        name: "safety",
        files: [
          { file: "1_init.up.sql", sha256: sha("-- one\n") },
          { file: "2_two.up.sql", sha256: sha("-- two\n") },
        ],
      },
    ],
  });
  assert.equal(
    digest,
    rollDigest(
      ENV,
      fx.sha,
      "box",
      body.databases.map((d) => ({ name: d.name, tree: treeDigest(d.files) })),
    ),
  );
});

test("recorded: waits for the release to serve, then ONE POST with the token in its header only; exit 0", async () => {
  const fx = fixture();
  const { digest } = recordOf(fx.reader, ENV, fx.sha, "ci");
  const e = env({
    serving: [fx.sha],
    posts: [{ status: 200, body: { recorded: true, id: 7, digest } }],
  });
  const r = await run(fx, e);
  assert.equal(r.code, 0, r.text);
  assert.match(
    r.text,
    /RECORDED ledger #7 for staging-gcp: [0-9a-f]{10}, 2 databases, 3 migration files/,
  );
  const post = e.calls.find((c) => c.init.method === "POST");
  assert.equal(post.url, `${BASE}${LEDGER_PATH}`);
  assert.equal(post.init.headers[TOKEN_HEADER], FAKE_TOKEN);
  assert.equal(post.init.redirect, "error");
  assert.equal(JSON.parse(post.init.body).sha, fx.sha);
  assert.equal(post.init.body.includes(FAKE_TOKEN), false, "the token is never in the body");
  const health = e.calls.find((c) => c.url.endsWith("/health"));
  assert.equal(health.init.headers, undefined, "/health gets no token");
  assert.equal(r.text.includes(FAKE_TOKEN), false);
});

test("a roll that does not serve the release writes nothing: no POST, exit 1, the gap named", async () => {
  const fx = fixture();
  const e = env({ serving: ["f".repeat(40)], posts: [{ status: 200, body: {} }] });
  const r = await run(fx, e);
  assert.equal(r.code, 1);
  assert.equal(e.calls.filter((c) => c.init.method === "POST").length, 0);
  assert.match(
    r.text,
    /NOT RECORDED: .*does not report [0-9a-f]{10} as its revision .*only a roll that serves is recorded/,
  );
  assert.match(
    r.text,
    /the ledger has a gap here that the migration guard judges from git history/,
  );
});

test("409 (an instance of the old build answered) is retried; a lasting 409 is not recorded", async () => {
  const fx = fixture();
  const { digest } = recordOf(fx.reader, ENV, fx.sha, "ci");
  const e = env({
    serving: [fx.sha],
    posts: [
      { status: 409, body: { code: "failed_precondition", message: "not yet" } },
      { status: 200, body: { recorded: true, id: 3, digest } },
    ],
  });
  const ok = await run(fx, e);
  assert.equal(ok.code, 0, ok.text);
  assert.equal(e.calls.filter((c) => c.init.method === "POST").length, 2);
  const stuck = env({ serving: [fx.sha], posts: [{ status: 409, body: { message: "not yet" } }] });
  const no = await run(fx, stuck);
  assert.equal(no.code, 1);
  assert.equal(stuck.calls.filter((c) => c.init.method === "POST").length, POST_TRIES);
});

test("already recorded with the same content: exit 0; with OTHER content: exit 1, loudly", async () => {
  const fx = fixture();
  const { digest } = recordOf(fx.reader, ENV, fx.sha, "ci");
  const same = await run(
    fx,
    env({ serving: [fx.sha], posts: [{ status: 200, body: { recorded: false, id: 4, digest } }] }),
  );
  assert.equal(same.code, 0, same.text);
  assert.match(same.text, /ALREADY RECORDED ledger #4/);
  const other = await run(
    fx,
    env({
      serving: [fx.sha],
      posts: [{ status: 200, body: { recorded: false, id: 4, digest: "0".repeat(64) } }],
    }),
  );
  assert.equal(other.code, 1);
  assert.match(
    other.text,
    /a record for this deploy already exists \(#4\) with OTHER content .*investigate before trusting the ledger/,
  );
});

test("no token, a 404, a bad base URL: not recorded (exit 1), nothing posted without a token; wrong arguments exit 2", async () => {
  const fx = fixture();
  const e = env({ serving: [fx.sha], posts: [{ status: 404, body: {} }] });
  const none = await run(fx, e, { vars: {} });
  assert.equal(none.code, 1);
  assert.match(none.text, /no DEPLOY_GUARD_TOKEN/);
  assert.deepEqual(e.calls, []);
  const nf = await run(fx, e);
  assert.equal(nf.code, 1);
  assert.match(nf.text, /answered 404/);
  const badBase = await run(fx, e, {
    vars: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN, DEPLOY_GUARD_BASE_URL: "http://x" },
  });
  assert.equal(badBase.code, 1);
  for (const args of [
    ["--env", "Staging", "--release", fx.sha, "--writer", "ci"],
    ["--env", ENV, "--release", "abc", "--writer", "ci"],
    ["--env", ENV, "--release", fx.sha, "--writer", "someone"],
    ["--env", ENV, "--release", fx.sha, "--writer", "ci", "--token", FAKE_TOKEN],
  ]) {
    const r = await main(args, {
      env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN },
      fetch: e.fetch,
      git: fx.reader,
    });
    assert.equal(r.code, 2, args.join(" "));
  }
});

test("the token never appears in output, even when the transport error or the answer quotes it", async () => {
  const fx = fixture();
  const quoting = {
    fetch: async (url) => {
      if (url.endsWith("/health"))
        return { ok: true, status: 200, json: async () => ({ revision: fx.sha }) };
      throw new Error(`request with ${FAKE_TOKEN} failed`);
    },
  };
  for (const vars of [
    { DEPLOY_GUARD_TOKEN: FAKE_TOKEN },
    { DEPLOY_GUARD_TOKEN: FAKE_TOKEN, GITHUB_ACTIONS: "true" },
  ]) {
    const r = await run(fx, quoting, { vars });
    assert.equal(r.code, 1);
    assert.equal(r.text.includes(FAKE_TOKEN), false, r.text);
    const echo = await run(
      fx,
      env({ serving: [fx.sha], posts: [{ status: 400, body: { message: `bad ${FAKE_TOKEN}` } }] }),
      { vars },
    );
    assert.equal(echo.text.includes(FAKE_TOKEN), false, echo.text);
  }
});

// ---- wired after every successful roll ---------------------------------------------------------------------------------

test("wired: backend.yml writes the ledger right after the roll-out step succeeded, with the Environment's token, never failing the job", () => {
  const yml = readFileSync(join(root, ".github/workflows/backend.yml"), "utf8");
  const deploy = yml.slice(yml.indexOf("\n  deploy:\n"));
  const rollAt = deploy.indexOf("name: Roll out ${{ inputs.sha || github.sha }}");
  const writerAt = deploy.indexOf(
    "node packages/academorix/cli/src/core/scripts/check/migration-roll-ledger.mjs",
  );
  const smokeAt = deploy.indexOf("name: Post-deploy smoke");
  assert.ok(
    rollAt > 0 && writerAt > rollAt && writerAt < smokeAt,
    "after the roll-out, before the smoke",
  );
  const rollStep = deploy.slice(deploy.lastIndexOf("- if:", rollAt), writerAt);
  assert.match(rollStep, /\n\s+id: rollout\n/);
  const step = deploy.slice(deploy.lastIndexOf("- if:", writerAt), smokeAt);
  assert.match(
    step,
    /- if: steps\.guard\.outputs\.ok == 'true' && steps\.rollout\.outcome == 'success'/,
  );
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /DEPLOY_GUARD_TOKEN: \$\{\{ secrets\.DEPLOY_GUARD_TOKEN \}\}/);
  assert.match(step, /DEPLOY_GUARD_BASE_URL: \$\{\{ vars\.DEPLOY_GUARD_BASE_URL \}\}/);
  assert.match(step, /--release "\$SHA"/);
  assert.match(step, /--writer ci/);
});

test("wired: the box deploy writes the ledger only after ROLLOUT end rc=0, through deploy-guard-env, and keeps the roll's exit code", () => {
  const box = readFileSync(
    join(root, "packages/academorix/cli/src/core/scripts/box/academorix-deploy"),
    "utf8",
  );
  const end = box.indexOf('log "ROLLOUT end $SHA rc=$rc"');
  const w = box.indexOf("migration-roll-ledger.mjs");
  assert.ok(end > 0 && w > end, "box: writer after ROLLOUT end");
  const tail = box.slice(end);
  assert.match(tail, /if \[ "\$rc" = 0 \]; then/);
  assert.match(tail, /"\$GUARD_ENV" "\$INF_ENV" --/);
  assert.match(tail, /--writer box/);
  assert.match(tail, /LEDGER WARNING/);
  assert.match(tail, /exit \$rc\s*$/);
  const hand = readFileSync(
    join(root, "packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh"),
    "utf8",
  );
  const roll = hand.indexOf('echo "rolling out');
  const hw = hand.indexOf(
    "node packages/academorix/cli/src/core/scripts/check/migration-roll-ledger.mjs",
  );
  assert.ok(roll > 0 && hw > roll, "hand deploy: writer after the rollout");
  assert.match(
    hand.slice(hw - 200),
    /--path=\/ci -- \\\n\s+node packages\/academorix\/cli\/src\/core\/scripts\/check\/migration-roll-ledger\.mjs .*--writer hand/,
  );
});

test("the writer posts, so it is not the guard: the guard and its library still never POST", () => {
  for (const f of ["migration-deploy-guard.mjs", "migration-order-lib.mjs"])
    assert.equal(
      readFileSync(join(here, "../../src/core/scripts/check", f), "utf8").includes('"POST"'),
      false,
      f,
    );
  const writer = readFileSync(
    join(here, "../../src/core/scripts/check/migration-roll-ledger.mjs"),
    "utf8",
  );
  for (const banned of [
    "writeFileSync",
    "rollouts",
    "conn-uri",
    "psql",
    "ENCORE_AUTH_KEY",
    "ENCORE_CLIENT_SECRET",
  ])
    assert.equal(writer.includes(banned), false, banned);
});
