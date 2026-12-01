// Deploy-time migration-order guard (ACA-2851) with fakes only: a throwaway git repository for the release and the
// deployed revision, a fake /health and a fake GET /internal/deploy/migrations. No real environment, token or database.
// Threat model under test (CTO 29 Nov 2026, FIG-88): no database credential anywhere on the deploy path (one GET with a
// narrow token instead); the token never appears in an argument or in output; ADVISORY mode only warns (exit 0) and
// BLOCKING mode refuses every problem, failing closed when it cannot read (never skips); the guard never writes. Round 2
// wave c2: once BLOCKING is on, no UNAPPLIED migration at or below a database's highest applied version can roll, while
// a migration already in the applied set (roll forward after a rollback, retry after migrate-then-fail) passes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  baseUrlOf,
  LEDGER_PATH,
  main,
  MIGRATIONS_PATH,
  MODE_FILE,
  parseMigrationsAnswer,
  releaseMode,
  scrub,
  TOKEN_HEADER,
} from "../../src/core/scripts/check/migration-deploy-guard.mjs";
import { makeGit } from "../../src/core/scripts/check/migration-order-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../../../..");
const temps = [];
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const FAKE_TOKEN = "fake-deploy-guard-token-for-tests-0123456789";
const ENV = "staging-gcp";
const APP = "academorix-xt52";
const BASE = `https://${ENV}-${APP}.encr.app`;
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

function tmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

/**
 * deployed: safety 1, 18, 19 and marketing 50; release: whatever `change` adds on top. `mode` is the release's
 * packages/academorix/cli/src/config/ci/migration-guard.json: "advisory" | "blocking" | a raw string written as is | null (no file).
 */
function fixture(change = () => {}, { mode = "blocking", deployedMode = null } = {}) {
  const dir = tmp("guard-repo-");
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: GIT_ENV });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const put = (path, body = "-- test\n") => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  const setMode = (m) => {
    if (m === null) rmSync(join(dir, MODE_FILE), { force: true });
    else put(MODE_FILE, m === "advisory" || m === "blocking" ? JSON.stringify({ mode: m }) : m);
  };
  const commit = (msg) => {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", msg);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  const svc = (path, name, numbers) => {
    put(
      `services/${path}/src/database/database.ts`,
      `export const db = new SQLDatabase("${name}", { migrations: "./migrations" });\n`,
    );
    for (const n of numbers) put(`services/${path}/src/database/migrations/${n}_m${n}.up.sql`);
  };
  svc("care/safety", "safety", [1, 18, 19]);
  svc("academorix/marketing", "marketing", [50]);
  setMode(deployedMode);
  const deployed = commit("deployed");
  change({ put, svc, rm: (p) => rmSync(join(dir, p)) });
  setMode(mode);
  const release = commit("release");
  return { dir, deployed, release, gitReader: makeGit({ cwd: dir }) };
}

/**
 * A throwaway repository whose safety folder holds exactly `commits[i]` (numbers, files `<n>_m<n>.up.sql`) at commit i
 * (marketing 50 throughout), committed in order on one line. `deployed` is the index the environment serves; the
 * release is the last commit.
 */
function historyFixture(commits, { deployed = 0, mode = "blocking" } = {}) {
  const dir = tmp("guard-history-");
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: GIT_ENV });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const put = (path, body = "-- test\n") => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  git("init", "-q", "-b", "main");
  put(
    "services/care/safety/src/database/database.ts",
    'export const db = new SQLDatabase("safety", { migrations: "./migrations" });\n',
  );
  put(
    "services/academorix/marketing/src/database/database.ts",
    'export const db = new SQLDatabase("marketing", { migrations: "./migrations" });\n',
  );
  put("services/academorix/marketing/src/database/migrations/50_m50.up.sql");
  put(MODE_FILE, JSON.stringify({ mode }));
  const shas = [];
  const folder = join(dir, "services/care/safety/src/database/migrations");
  for (const [i, numbers] of commits.entries()) {
    rmSync(folder, { recursive: true, force: true });
    for (const n of numbers) put(`services/care/safety/src/database/migrations/${n}_m${n}.up.sql`);
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", `step ${i}`);
    shas.push(git("rev-parse", "HEAD"));
  }
  const at = shas[deployed];
  const last = shas[shas.length - 1];
  if (at === undefined || last === undefined) throw new Error("historyFixture: no such commit");
  return { dir, deployed: at, release: last, shas, gitReader: makeGit({ cwd: dir }) };
}

/** 1..n */
const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** The endpoint's answer for `applied`: db → version | [versions] | null (no table) | "unreadable" | "dirty:<n>". */
function answerFor(applied) {
  return {
    databases: Object.entries(applied).map(([name, a]) => {
      if (Array.isArray(a))
        return { name, state: "read", versions: a, highest: a[a.length - 1] ?? null, dirty: false };
      if (a === "unreadable")
        return { name, state: "unreadable", versions: [], highest: null, dirty: false };
      if (typeof a === "string" && a.startsWith("dirty:")) {
        const n = Number(a.slice(6));
        return { name, state: "read", versions: [n], highest: n, dirty: true };
      }
      if (a === null) return { name, state: "read", versions: [], highest: null, dirty: false };
      return { name, state: "read", versions: [a], highest: a, dirty: false };
    }),
  };
}

/** An empty roll ledger page (round 3): no record yet, so every database is judged as in round 2. */
const EMPTY_LEDGER = { env: ENV, records: [], trees: {}, next: null };
const ledgerUrl = (base = BASE) => `${base}${LEDGER_PATH}?after=0&limit=500`;

/** A fake fetch for /health, the migrations endpoint and the (empty) roll ledger; records every call. */
function fakeFetch({ revision, healthStatus = 200, applied, migrationsStatus = 200, body } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/health")) {
      if (revision instanceof Error) throw revision;
      return {
        ok: healthStatus >= 200 && healthStatus < 300,
        status: healthStatus,
        json: async () => ({ ok: true, revision }),
      };
    }
    if (url.endsWith(MIGRATIONS_PATH)) {
      if (migrationsStatus instanceof Error) throw migrationsStatus;
      return {
        ok: migrationsStatus >= 200 && migrationsStatus < 300,
        status: migrationsStatus,
        json: async () => (body === undefined ? answerFor(applied) : body),
      };
    }
    if (url.includes(`${LEDGER_PATH}?`))
      return { ok: true, status: 200, json: async () => EMPTY_LEDGER };
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetch, calls };
}

async function guard(
  fx,
  {
    applied = { safety: 19, marketing: 50 },
    revision,
    args = [],
    env = { DEPLOY_GUARD_TOKEN: FAKE_TOKEN },
    healthStatus = 200,
    migrationsStatus = 200,
    body,
  } = {},
) {
  const f = fakeFetch({
    revision: revision === undefined ? fx.deployed : revision,
    healthStatus,
    applied,
    migrationsStatus,
    body,
  });
  const gitCalls = [];
  const git = (a, o) => {
    gitCalls.push(a[0]);
    return fx.gitReader(a, o);
  };
  const out = await main(["--env", ENV, "--release", fx.release, ...args], {
    env,
    fetch: f.fetch,
    git,
  });
  return { ...out, text: out.lines.join("\n"), fetchCalls: f.calls, gitCalls };
}

const migrationCalls = (r) => r.fetchCalls.filter((c) => c.url.endsWith(MIGRATIONS_PATH));

// ---- the verdicts (blocking) ----------------------------------------------------------------------------------------

test("fine: a release adding migrations above every applied version may roll", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/20_next.up.sql"),
  );
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.match(
    r.text,
    /mode BLOCKING \(packages\/academorix\/cli\/src\/config\/ci\/migration-guard\.json at the release\)/,
  );
  assert.match(r.text, /care\/safety \(safety\): applied 19/);
  assert.match(
    r.text,
    /ALLOWED: no unapplied migration at or below a database's highest applied version \(2 databases\)/,
  );
  assert.deepEqual(
    r.fetchCalls.map((c) => c.url),
    [`${BASE}/health`, `${BASE}${MIGRATIONS_PATH}`, ledgerUrl()],
  );
  assert.match(r.text, /ledger for staging-gcp: no record yet \(bootstrap/);
});

test("below applied: safety 15 under applied 19 REFUSES the roll in blocking mode, naming service, file and version", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/15_paper_consent.up.sql"),
  );
  const r = await guard(fx);
  assert.equal(r.code, 1);
  assert.match(
    r.text,
    /REFUSED care\/safety: 15_paper_consent\.up\.sql \(number 15\) is not in the applied set of safety \(commit [0-9a-f]{10} held 18_m18\.up\.sql without it, so a roll of that commit moved past 15 and skipped it\) and is at or below the highest applied version 19: Encore would skip it\. Renumber it to 20 \(the next free number\)\./,
  );
  assert.match(r.text, /REFUSE the roll of [0-9a-f]{10} to staging-gcp: 1 problem\(s\) above/);
});

test("duplicate of an applied number with another name (19_other vs the applied 19_m19) is refused too", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/19_other.up.sql"),
  );
  const r = await guard(fx);
  assert.equal(r.code, 1);
  assert.match(
    r.text,
    /19_other\.up\.sql \(number 19\) is not in the applied set of safety \(version 19 that ran is 19_m19\.up\.sql \(the deployed revision's\), not this file\)/,
  );
  assert.doesNotMatch(r.text, /REFUSED care\/safety: 19_m19/, "the file that ran passes");
});

test("an applied migration edited afterwards is a warning, not a refusal (it never re-runs)", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/18_m18.up.sql", "-- edited\n"),
  );
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.match(
    r.text,
    /warning: care\/safety: 18_m18\.up\.sql was applied \(version 19\) and has changed since/,
  );
});

test("a database new in this release (the deployed revision does not declare it) is allowed with a note", async () => {
  const fx = fixture(({ svc }) => svc("care/newdb", "newdb", [1, 2]));
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /note: care\/newdb: database newdb is new in this release/);
});

test("an empty database (no schema_migrations yet) is fine: every file runs", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/20_next.up.sql"),
  );
  const r = await guard(fx, { applied: { safety: null, marketing: 50 } });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /care\/safety \(safety\): applied none/);
});

// ---- the applied set, file by file (round 2, wave c2: rollback and retry) -------------------------------------------

test("rollback: deployed 1..16, release 1..19, 19 applied: 17 and 18 never ran and are REFUSED by name; 19 passes", async () => {
  // History: 1..16 (rolled back to), then 19 alone (rolled: the database moved to 19 past 17 and 18), then 17 and 18.
  const fx = historyFixture([upTo(16), [...upTo(16), 19], upTo(19)], { deployed: 0 });
  const r = await guard(fx, { applied: { safety: 19, marketing: 50 } });
  assert.equal(r.code, 1, r.text);
  const via = fx.shas[1].slice(0, 10);
  assert.match(
    r.text,
    new RegExp(
      `REFUSED care/safety: 17_m17\\.up\\.sql \\(number 17\\) is not in the applied set of safety \\(commit ${via} held 19_m19\\.up\\.sql without it, so a roll of that commit moved past 17 and skipped it\\) and is at or below the highest applied version 19: Encore would skip it\\. Renumber it to 20 \\(the next free number\\)\\.`,
    ),
  );
  assert.match(
    r.text,
    /REFUSED care\/safety: 18_m18\.up\.sql \(number 18\) is not in the applied set of safety .*Renumber it to 21 \(the next free number\)\./,
  );
  assert.doesNotMatch(
    r.text,
    /REFUSED care\/safety: (?!1[78]_m1[78]\.up\.sql)/,
    "only 17 and 18 are refused",
  );
  assert.match(
    r.text,
    /care\/safety \(safety\): applied 19; release files in the applied set: 1-16, 19; NOT applied: 17-18/,
  );
  assert.match(r.text, /REFUSE the roll of [0-9a-f]{10} to staging-gcp: 2 problem\(s\) above/);
});

test("rollback, advisory: the same two files are warnings naming file and next free number; the roll goes on", async () => {
  const fx = historyFixture([upTo(16), [...upTo(16), 19], upTo(19)], {
    deployed: 0,
    mode: "advisory",
  });
  const r = await guard(fx, { applied: { safety: 19, marketing: 50 } });
  assert.equal(r.code, 0, r.text);
  assert.match(
    r.text,
    /WARNING \(advisory; blocking mode would refuse\): care\/safety: 17_m17\.up\.sql .*Renumber it to 20/,
  );
  assert.match(
    r.text,
    /WARNING \(advisory; blocking mode would refuse\): care\/safety: 18_m18\.up\.sql .*Renumber it to 21/,
  );
  assert.match(r.text, /ADVISORY: 2 problem\(s\) above/);
  assert.doesNotMatch(r.text, /REFUSE/);
});

test("retry after migrate-then-fail: every release file already ran (all applied), so the plain retry passes", async () => {
  // 1..16 deployed; the release 1..19 migrated the database to 19 and its rollout failed; the environment still serves 1..16.
  const together = historyFixture([upTo(16), upTo(19)], { deployed: 0 });
  const r = await guard(together, { applied: { safety: 19, marketing: 50 } });
  assert.equal(r.code, 0, r.text);
  assert.match(
    r.text,
    /care\/safety \(safety\): applied 19; release files in the applied set: 1-19\n/,
  );
  assert.match(r.text, /ALLOWED/);
  // The same when 17, 18 and 19 arrived one commit at a time, in order.
  const stepwise = historyFixture([upTo(16), upTo(17), upTo(18), upTo(19)], { deployed: 0 });
  const s = await guard(stepwise, { applied: { safety: 19, marketing: 50 } });
  assert.equal(s.code, 0, s.text);
  assert.doesNotMatch(s.text, /NOT applied/);
});

test("roll forward after a rollback that left every file applied passes (round 1 refused it)", async () => {
  // 1..19 rolled (applied 19), rolled back to 1..16, now 1..20 rolls forward: 17..19 ran, 20 runs now.
  const fx = historyFixture([upTo(16), upTo(19), upTo(20)], { deployed: 0 });
  const r = await guard(fx, { applied: { safety: 19, marketing: 50 } });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /release files in the applied set: 1-19\n/);
  // Rolling back again (the release is older than the database) passes with the rollback warning only.
  const back = historyFixture([upTo(19), upTo(16)], { deployed: 0 });
  const b = await guard(back, { applied: { safety: 19, marketing: 50 } });
  assert.equal(b.code, 0, b.text);
  assert.match(
    b.text,
    /applied version 19 is above the release's highest migration 16 \(a rollback\?\)/,
  );
});

test("a real skip is refused: the deployed 19 ran past 17, and a release adding 17 under it never runs it", async () => {
  const fx = historyFixture([upTo(16), [...upTo(16), 19], [...upTo(17), 19]], { deployed: 1 });
  const r = await guard(fx, { applied: { safety: 19, marketing: 50 } });
  assert.equal(r.code, 1, r.text);
  assert.match(
    r.text,
    /REFUSED care\/safety: 17_m17\.up\.sql \(number 17\) is not in the applied set of safety \(commit [0-9a-f]{10} held 19_m19\.up\.sql without it.*Renumber it to 20 \(the next free number\)\./,
  );
  assert.match(r.text, /REFUSE the roll of [0-9a-f]{10} to staging-gcp: 1 problem\(s\) above/);
  // A file deleted while a higher one stayed, then brought back, cannot be proven either.
  const gap = historyFixture([upTo(18), [...upTo(16), 18], upTo(18)], { deployed: 1 });
  const g = await guard(gap, { applied: { safety: 18, marketing: 50 } });
  assert.equal(g.code, 1, g.text);
  assert.match(
    g.text,
    /REFUSED care\/safety: 17_m17\.up\.sql \(number 17\) is not in the applied set/,
  );
});

test("when the environment records the whole applied set, it is the set: a number it lacks has not run", async () => {
  const fx = historyFixture([upTo(16), upTo(19)], { deployed: 0 });
  const gap = await guard(fx, { applied: { safety: [...upTo(16), 19], marketing: 50 } });
  assert.equal(gap.code, 1, gap.text);
  assert.match(
    gap.text,
    /17_m17\.up\.sql \(number 17\) is not in the applied set of safety \(version 17 is not among the recorded versions\)/,
  );
  assert.match(gap.text, /18_m18\.up\.sql .*Renumber it to 21/);
  const all = await guard(fx, { applied: { safety: upTo(19), marketing: 50 } });
  assert.equal(all.code, 0, all.text);
});

test("a shallow clone cannot prove the applied set: blocking refuses, advisory warns, nothing guessed", async () => {
  for (const [mode, code] of [
    ["blocking", 1],
    ["advisory", 0],
  ]) {
    // Three commits, cloned two deep: the first is cut off, so git marks the clone shallow.
    const src = historyFixture([upTo(10), upTo(16), upTo(19)], { deployed: 1, mode });
    const dir = tmp("guard-shallow-");
    const c = spawnSync("git", ["clone", "-q", "--depth", "2", `file://${src.dir}`, dir], {
      encoding: "utf8",
      env: GIT_ENV,
    });
    assert.equal(c.status, 0, c.stderr);
    const fx = { ...src, dir, gitReader: makeGit({ cwd: dir }) };
    const r = await guard(fx, { applied: { safety: 19, marketing: 50 } });
    assert.equal(r.code, code, r.text);
    assert.match(r.text, /the git history is shallow .*cannot be proven file by file/);
    assert.doesNotMatch(r.text, /ALLOWED/);
  }
});

test("dry-run takes a whole applied set by hand too ([versions]), and refuses a malformed one", async () => {
  const fx = historyFixture([upTo(16), upTo(19)], { deployed: 0 });
  const appliedFile = join(tmp("guard-applied-set-"), "applied.json");
  writeFileSync(appliedFile, JSON.stringify({ safety: [...upTo(16), 19], marketing: 50 }));
  const r = await guard(fx, {
    env: {},
    args: ["--dry-run", "--deployed-sha", fx.deployed, "--applied", appliedFile],
  });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /DRY-RUN REFUSED care\/safety: 17_m17/);
  for (const bad of [[], [19, 17], [1.5], ["19"]]) {
    writeFileSync(appliedFile, JSON.stringify({ safety: bad }));
    const b = await guard(fx, {
      env: {},
      args: ["--dry-run", "--deployed-sha", fx.deployed, "--applied", appliedFile],
    });
    assert.equal(b.code, 2, JSON.stringify(bad));
    assert.match(
      b.text,
      /--applied: safety must be a whole number, a non-empty ascending list of them, or null/,
    );
  }
});

// ---- advisory vs blocking: ONE switch, in the release ---------------------------------------------------------------

test("advisory: the same refusal is a warning, the roll goes on (exit 0), and names the file and the next number", async () => {
  const fx = fixture(
    ({ put }) => put("services/care/safety/src/database/migrations/15_paper_consent.up.sql"),
    {
      mode: "advisory",
    },
  );
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /mode ADVISORY/);
  assert.match(
    r.text,
    /WARNING \(advisory; blocking mode would refuse\): care\/safety: 15_paper_consent\.up\.sql \(number 15\) is not in the applied set of safety .*at or below the highest applied version 19: Encore would skip it\. Renumber it to 20 \(the next free number\)\./,
  );
  assert.match(
    r.text,
    /ADVISORY: 1 problem\(s\) above; the roll of [0-9a-f]{10} to staging-gcp goes on/,
  );
  assert.doesNotMatch(r.text, /REFUSE/);
  assert.doesNotMatch(r.text, /::warning/, "no annotation outside GitHub Actions");
  const inActions = await guard(fx, {
    env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN, GITHUB_ACTIONS: "true" },
  });
  assert.equal(inActions.code, 0);
  assert.match(
    inActions.text,
    /^::warning title=Migration-order guard \(advisory\)::care\/safety: 15_paper_consent/m,
  );
});

test("advisory: a fail-closed reason (no token, unreadable endpoint) only warns; blocking refuses it", async () => {
  for (const [mode, code] of [
    ["advisory", 0],
    ["blocking", 1],
  ]) {
    const fx = fixture(() => {}, { mode });
    const noToken = await guard(fx, { env: {} });
    assert.equal(noToken.code, code, noToken.text);
    assert.match(noToken.text, /no DEPLOY_GUARD_TOKEN in the deploy environment/);
    assert.deepEqual(migrationCalls(noToken), [], "nothing is asked without a token");
    const down = await guard(fx, { migrationsStatus: 503 });
    assert.equal(down.code, code, down.text);
    assert.match(
      down.text,
      /cannot read the applied versions from https:\/\/staging-gcp-academorix-xt52\.encr\.app\/internal\/deploy\/migrations \(.*answered HTTP 503\)/,
    );
  }
});

test("the mode comes from the RELEASE: no file is advisory; an unreadable or unknown file is blocking", async () => {
  const none = fixture(() => {}, { mode: null, deployedMode: "blocking" });
  assert.equal((await guard(none, { env: {} })).code, 0, "no file in the release: advisory");
  assert.match(
    (await guard(none, { env: {} })).text,
    /mode ADVISORY \(no packages\/academorix\/cli\/src\/config\/ci\/migration-guard\.json in the release \(default\)\)/,
  );
  const garbage = fixture(() => {}, { mode: "{ not json", deployedMode: "advisory" });
  const g = await guard(garbage, { env: {} });
  assert.equal(g.code, 1);
  assert.match(
    g.text,
    /mode BLOCKING \(packages\/academorix\/cli\/src\/config\/ci\/migration-guard\.json is not JSON\)/,
  );
  const unknown = fixture(() => {}, { mode: JSON.stringify({ mode: "warn" }) });
  const u = await guard(unknown, { env: {} });
  assert.equal(u.code, 1);
  assert.match(u.text, /has no "mode" of advisory or blocking/);
  assert.deepEqual(releaseMode(none.gitReader, none.release), {
    mode: "advisory",
    source:
      "no packages/academorix/cli/src/config/ci/migration-guard.json in the release (default)",
  });
});

test("this repository ships ADVISORY: the default stays advisory until the endpoint is live on staging and production", () => {
  const doc = JSON.parse(readFileSync(join(root, MODE_FILE), "utf8"));
  assert.equal(doc.mode, "advisory");
});

// ---- fails closed in blocking mode ------------------------------------------------------------------------------------

test("fails closed: an unreadable /health, a non-sha revision, or a revision git does not have refuses", async () => {
  const fx = fixture();
  const down = await guard(fx, { revision: new Error("connect ECONNREFUSED") });
  assert.equal(down.code, 1);
  assert.match(
    down.text,
    /cannot read the deployed revision from https:\/\/staging-gcp-academorix-xt52\.encr\.app\/health \(connect ECONNREFUSED\)/,
  );
  const http = await guard(fx, { healthStatus: 503 });
  assert.equal(http.code, 1);
  assert.match(http.text, /answered HTTP 503/);
  const bad = await guard(fx, { revision: "dev" });
  assert.equal(bad.code, 1);
  assert.match(bad.text, /no full commit sha in "revision"/);
  const unknown = await guard(fx, { revision: "f".repeat(40) });
  assert.equal(unknown.code, 1);
  assert.match(unknown.text, /git does not have the deployed revision f{40}/);
});

test("fails closed: a wrong or unset token (404), a broken answer, an unreadable or dirty database refuses", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/20_next.up.sql"),
  );
  const nf = await guard(fx, { migrationsStatus: 404 });
  assert.equal(nf.code, 1);
  assert.match(
    nf.text,
    /answered 404: DeployGuardToken is unset on that environment, or DEPLOY_GUARD_TOKEN does not match it/,
  );
  const unreadable = await guard(fx, { applied: { safety: "unreadable", marketing: 50 } });
  assert.equal(unreadable.code, 1);
  assert.match(
    unreadable.text,
    /REFUSED care\/safety \(safety\): cannot read the applied version: the environment's endpoint could not read this database in time/,
  );
  const dirty = await guard(fx, { applied: { safety: "dirty:19", marketing: 50 } });
  assert.equal(dirty.code, 1);
  assert.match(dirty.text, /schema_migrations is marked dirty at version 19/);
  const missing = await guard(fx, { applied: { marketing: 50 } });
  assert.equal(
    missing.code,
    1,
    "a known database the endpoint does not list is refused, not skipped",
  );
  assert.match(
    missing.text,
    /REFUSED care\/safety \(safety\): cannot read the applied version: not read/,
  );
  for (const body of [
    [],
    { databases: [], extra: 1 },
    {
      databases: [
        { name: "safety", state: "read", versions: [19], highest: 19, dirty: false, rows: [] },
      ],
    },
    {
      databases: [{ name: "safety", state: "read", versions: [19, 18], highest: 18, dirty: false }],
    },
    { databases: [{ name: "safety", state: "read", versions: [19], highest: 18, dirty: false }] },
    { databases: [{ name: "safety", state: "odd", versions: [], highest: null, dirty: false }] },
  ]) {
    const r = await guard(fx, { body });
    assert.equal(r.code, 1, JSON.stringify(body));
    assert.match(r.text, /cannot read the applied versions from/);
  }
});

test("the endpoint's answer is read strictly: versions only, ascending, highest = last", () => {
  const ok = parseMigrationsAnswer({
    databases: [
      { name: "safety", state: "read", versions: [17, 19], highest: 19, dirty: false },
      { name: "fresh", state: "read", versions: [], highest: null, dirty: false },
    ],
  });
  assert.deepEqual(ok.get("safety"), {
    state: "read",
    version: 19,
    dirty: false,
    versions: [17, 19],
  });
  assert.deepEqual(ok.get("fresh"), { state: "read", version: null, dirty: false, versions: [] });
  assert.throws(
    () =>
      parseMigrationsAnswer({
        databases: [
          { name: "a", state: "read", versions: [1], highest: 1, dirty: false },
          { name: "a", state: "read", versions: [1], highest: 1, dirty: false },
        ],
      }),
    /listed twice/,
  );
  assert.throws(
    () =>
      parseMigrationsAnswer({
        databases: [{ name: "a; drop", state: "read", versions: [], highest: null, dirty: false }],
      }),
    /no valid name/,
  );
});

// ---- the token: one header, one GET, never an argument, never printed ---------------------------------------------

test("the token goes only in X-Deploy-Guard-Token of the one GET to the endpoint; /health gets no token", async () => {
  const fx = fixture();
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  const [health, migrations, rolls, ...rest] = r.fetchCalls;
  assert.deepEqual(rest, []);
  assert.equal(rolls.url, ledgerUrl());
  assert.equal(rolls.init.method, "GET");
  assert.equal(rolls.init.redirect, "error");
  assert.equal(rolls.init.headers[TOKEN_HEADER], FAKE_TOKEN);
  assert.equal(health.init.method, "GET");
  assert.equal(health.init.headers, undefined);
  assert.equal(migrations.url, `${BASE}${MIGRATIONS_PATH}`);
  assert.equal(migrations.init.method, "GET");
  assert.equal(migrations.init.redirect, "error", "a redirect can never carry the token elsewhere");
  assert.equal(migrations.init.headers[TOKEN_HEADER], FAKE_TOKEN);
  assert.equal(TOKEN_HEADER, "X-Deploy-Guard-Token");
});

test("the token never appears in output, even when the transport error quotes it", async () => {
  const fx = fixture();
  for (const opts of [
    { migrationsStatus: new Error(`request to ${BASE} with header ${FAKE_TOKEN} failed`) },
    { migrationsStatus: 404 },
    { body: { leaked: FAKE_TOKEN } },
  ]) {
    for (const env of [
      { DEPLOY_GUARD_TOKEN: FAKE_TOKEN },
      { DEPLOY_GUARD_TOKEN: FAKE_TOKEN, GITHUB_ACTIONS: "true" },
    ]) {
      const r = await guard(fx, { ...opts, env });
      assert.equal(r.text.includes(FAKE_TOKEN), false, r.text);
    }
  }
  assert.equal(scrub(`x ${FAKE_TOKEN} y`, [FAKE_TOKEN]), "x <redacted> y");
});

test("DEPLOY_GUARD_BASE_URL: an https origin replaces Encore's URL for both calls; anything else refuses in blocking mode", async () => {
  assert.equal(baseUrlOf(ENV, APP, undefined), BASE);
  assert.equal(baseUrlOf(ENV, APP, "  "), BASE);
  assert.equal(
    baseUrlOf(ENV, APP, "https://staging.api.example.com/"),
    "https://staging.api.example.com",
  );
  const fx = fixture();
  const r = await guard(fx, {
    env: {
      DEPLOY_GUARD_TOKEN: FAKE_TOKEN,
      DEPLOY_GUARD_BASE_URL: "https://staging.api.example.com",
    },
  });
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(
    r.fetchCalls.map((c) => c.url),
    [
      "https://staging.api.example.com/health",
      `https://staging.api.example.com${MIGRATIONS_PATH}`,
      ledgerUrl("https://staging.api.example.com"),
    ],
  );
  for (const bad of [
    "http://staging.api.example.com",
    "https://u:p@staging.api.example.com",
    "https://staging.api.example.com/x",
    "https://staging.api.example.com/?a=1",
    "not a url",
  ]) {
    const b = await guard(fx, {
      env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN, DEPLOY_GUARD_BASE_URL: bad },
    });
    assert.equal(b.code, 1, bad);
    assert.match(b.text, /mode BLOCKING/);
    assert.match(b.text, /REFUSED DEPLOY_GUARD_BASE_URL (is not a URL|must be an https origin)/);
    assert.match(b.text, /REFUSE the roll of [0-9a-f]{10} to staging-gcp: 1 problem\(s\) above/);
    assert.deepEqual(b.fetchCalls, []);
    assert.equal(b.text.includes(FAKE_TOKEN), false);
  }
});

test("advisory: a bad DEPLOY_GUARD_BASE_URL only warns and the roll goes on (exit 0), asking nothing", async () => {
  const fx = fixture(() => {}, { mode: "advisory" });
  for (const bad of [
    "https://staging.api.academorix.com/health",
    "http://staging.api.example.com",
    "not a url",
  ]) {
    const r = await guard(fx, {
      env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN, DEPLOY_GUARD_BASE_URL: bad },
    });
    assert.equal(r.code, 0, `${bad}: ${r.text}`);
    assert.match(r.text, /mode ADVISORY/);
    assert.match(
      r.text,
      /WARNING \(advisory; blocking mode would refuse\): DEPLOY_GUARD_BASE_URL (is not a URL|must be an https origin)/,
    );
    assert.match(
      r.text,
      /ADVISORY: 1 problem\(s\) above; the roll of [0-9a-f]{10} to staging-gcp goes on/,
    );
    assert.doesNotMatch(r.text, /REFUSE/);
    assert.deepEqual(r.fetchCalls, [], "nothing is asked of a host it cannot trust");
    const inActions = await guard(fx, {
      env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN, DEPLOY_GUARD_BASE_URL: bad, GITHUB_ACTIONS: "true" },
    });
    assert.equal(inActions.code, 0);
    assert.match(
      inActions.text,
      /^::warning title=Migration-order guard \(advisory\)::DEPLOY_GUARD_BASE_URL/m,
    );
  }
});

test("the one exception: a release commit git does not have stops the roll (exit 1) whatever the mode, asking nothing", async () => {
  const fx = fixture(() => {}, { mode: "advisory" });
  const missing = "e".repeat(40);
  const r = await main(["--env", ENV, "--release", missing], {
    env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN },
    fetch: async () => {
      throw new Error("nothing may be fetched");
    },
    git: fx.gitReader,
  });
  assert.equal(r.code, 1);
  assert.equal(r.mode, null, "the mode is unknown: it lives in the missing commit");
  assert.match(
    r.lines.join("\n"),
    /REFUSE the roll of e{10} to staging-gcp: git does not have the release commit, so its mode \(packages\/academorix\/cli\/src\/config\/ci\/migration-guard\.json\) cannot be read/,
  );
});

test("a deploy can never be fed the answers: --applied and --deployed-sha need --dry-run; bad arguments are exit 2", async () => {
  const fx = fixture();
  const fed = await guard(fx, { args: ["--applied", "/dev/null"] });
  assert.equal(fed.code, 2);
  assert.match(fed.text, /--deployed-sha, --applied and --ledger are for --dry-run only/);
  const fedLedger = await guard(fx, { args: ["--ledger", "/dev/null"] });
  assert.equal(fedLedger.code, 2, "a deploy can never be fed a ledger");
  const fedSha = await guard(fx, { args: ["--deployed-sha", fx.release] });
  assert.equal(fedSha.code, 2);
  const r = await main(["--env", "Staging GCP", "--release", "abc"], {});
  assert.equal(r.code, 2);
  const tokenArg = await guard(fx, { args: ["--token", FAKE_TOKEN] });
  assert.equal(tokenArg.code, 2, "there is no token argument");
});

test("dry-run: hand-given deployed revision and applied versions, same verdicts and exit codes, nothing fetched", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/15_late.up.sql"),
  );
  const appliedFile = join(tmp("guard-applied-"), "applied.json");
  writeFileSync(appliedFile, JSON.stringify({ safety: 19, marketing: 50 }));
  const r = await guard(fx, {
    env: {},
    args: ["--dry-run", "--deployed-sha", fx.deployed, "--applied", appliedFile],
  });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /DRY-RUN REFUSED care\/safety: 15_late\.up\.sql/);
  assert.match(r.text, /deployed [0-9a-f]{10} \(given by hand\)/);
  assert.deepEqual(r.fetchCalls, []);
  writeFileSync(appliedFile, JSON.stringify({ safety: 20, marketing: 50 }));
  const fine = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/21_ok.up.sql"),
  );
  const ok = await guard(fine, {
    env: {},
    args: ["--dry-run", "--deployed-sha", fine.deployed, "--applied", appliedFile],
  });
  assert.equal(ok.code, 0, ok.text);
  assert.match(ok.text, /DRY-RUN ALLOWED/);
});

// ---- never writes, holds no database credential ---------------------------------------------------------------------

/** Every file under `dir` with its size and mtime. */
function snapshot(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const s = statSync(p);
        out.push(`${p} ${s.size} ${s.mtimeMs}`);
      }
    }
  };
  walk(dir);
  return out.sort();
}

test("never writes: three GETs, read-only git, and no file touched", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/src/database/migrations/20_next.up.sql"),
  );
  const before = snapshot(fx.dir);
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(snapshot(fx.dir), before);
  assert.equal(r.fetchCalls.length, 3);
  for (const f of r.fetchCalls) assert.equal(f.init.method, "GET");
  for (const g of r.gitCalls)
    assert.ok(["rev-parse", "ls-tree", "grep", "cat-file", "log"].includes(g), `git ${g}`);
});

test("never writes and never holds a database credential (source): no write call, no command, no DB login", () => {
  for (const f of ["migration-deploy-guard.mjs", "migration-order-lib.mjs"]) {
    const src = readFileSync(join(here, "../../src/core/scripts/check", f), "utf8");
    for (const banned of [
      "writeFileSync",
      "appendFileSync",
      "createWriteStream",
      "mkdirSync",
      "rmSync",
      "unlinkSync",
      "renameSync",
      "copyFileSync",
      "writeFile(",
      '"POST"',
      "rollouts",
      "conn-uri",
      "psql",
      "PGPASSWORD",
      "ENCORE_AUTH_KEY",
    ])
      assert.equal(src.includes(banned), false, `${f} contains ${banned}`);
  }
  const guardSrc = readFileSync(
    join(here, "../../src/core/scripts/check/migration-deploy-guard.mjs"),
    "utf8",
  );
  assert.equal(guardSrc.includes("node:child_process"), false, "the guard runs no command itself");
});

test("no database credential path is left on the deploy paths (ENCORE_AUTH_KEY / encore db conn-uri removed)", () => {
  for (const f of [
    ".github/workflows/backend.yml",
    "packages/academorix/cli/src/core/scripts/box/academorix-deploy",
    "packages/academorix/cli/src/core/scripts/box/encore-login",
    "packages/academorix/cli/src/core/scripts/box/deploy-guard-env",
    "packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh",
  ]) {
    const src = readFileSync(join(root, f), "utf8");
    for (const banned of ["ENCORE_AUTH_KEY", "conn-uri", "--auth-key", "psql"])
      assert.equal(src.includes(banned), false, `${f} contains ${banned}`);
  }
});

// ---- wired in before every roll ---------------------------------------------------------------------------------------

test("wired: backend.yml runs the guard before the roll with the Environment's DEPLOY_GUARD_TOKEN, no Encore CLI login", () => {
  const yml = readFileSync(join(root, ".github/workflows/backend.yml"), "utf8");
  const deploy = yml.slice(yml.indexOf("\n  deploy:\n"));
  const guardAt = deploy.indexOf(
    "node packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs",
  );
  const rollAt = deploy.indexOf("name: Roll out ${{ inputs.sha || github.sha }}");
  assert.ok(guardAt > 0 && rollAt > guardAt, "the guard step comes before the roll-out step");
  const step = deploy.slice(deploy.lastIndexOf("- if:", guardAt), rollAt);
  assert.match(step, /DEPLOY_GUARD_TOKEN: \$\{\{ secrets\.DEPLOY_GUARD_TOKEN \}\}/);
  assert.match(step, /DEPLOY_GUARD_BASE_URL: \$\{\{ vars\.DEPLOY_GUARD_BASE_URL \}\}/);
  assert.match(step, /--release "\$SHA"/);
  assert.doesNotMatch(step, /continue-on-error|--dry-run|--applied|--deployed-sha|\|\| true/);
  assert.doesNotMatch(
    deploy.slice(0, rollAt),
    /encore-cli/,
    "no Encore CLI is set up for the guard",
  );
});

test("wired: the box deploy and the hand deploy run the guard before the rollout; blocking stops on a refusal", () => {
  const box = readFileSync(
    join(root, "packages/academorix/cli/src/core/scripts/box/academorix-deploy"),
    "utf8",
  );
  const g = box.indexOf("migration-deploy-guard.mjs");
  assert.ok(g > 0 && g < box.indexOf('log "ROLLOUT start'), "box: guard before ROLLOUT start");
  assert.match(box, /deploy-guard-env/);
  assert.match(box, /die "migration guard refused/);
  assert.match(box, /packages\/academorix\/cli\/src\/config\/ci\/migration-guard\.json/);
  const hand = readFileSync(
    join(root, "packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh"),
    "utf8",
  );
  const h = hand.indexOf(
    "node packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs",
  );
  assert.ok(
    h > 0 && h < hand.indexOf('echo "rolling out'),
    "hand deploy: guard before the rollout",
  );
  assert.match(hand, /--path=\/ci/);
});
