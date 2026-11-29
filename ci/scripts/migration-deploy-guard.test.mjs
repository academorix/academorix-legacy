// Deploy-time migration-order guard (ACA-2851) with fakes only: a throwaway git repository for the release and the
// deployed revision, a fake /health and a fake GET /internal/deploy/migrations. No real environment, token or database.
// Threat model under test (CTO 29 Nov 2026, FIG-88): no database credential anywhere on the deploy path (one GET with a
// narrow token instead); the token never appears in an argument or in output; ADVISORY mode only warns (exit 0) and
// BLOCKING mode refuses every problem, failing closed when it cannot read (never skips); the guard never writes.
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
  main,
  MIGRATIONS_PATH,
  MODE_FILE,
  parseMigrationsAnswer,
  releaseMode,
  scrub,
  TOKEN_HEADER,
} from "./migration-deploy-guard.mjs";
import { makeGit } from "./migration-order-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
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
 * ci/migration-guard.json: "advisory" | "blocking" | a raw string written as is | null (no file).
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
      `services/${path}/db.ts`,
      `export const db = new SQLDatabase("${name}", { migrations: "./migrations" });\n`,
    );
    for (const n of numbers) put(`services/${path}/migrations/${n}_m${n}.up.sql`);
  };
  svc("care/safety", "safety", [1, 18, 19]);
  svc("comms/marketing", "marketing", [50]);
  setMode(deployedMode);
  const deployed = commit("deployed");
  change({ put, svc, rm: (p) => rmSync(join(dir, p)) });
  setMode(mode);
  const release = commit("release");
  return { dir, deployed, release, gitReader: makeGit({ cwd: dir }) };
}

/** The endpoint's answer for `applied`: db → version | null (no table) | "unreadable" | "dirty:<n>". */
function answerFor(applied) {
  return {
    databases: Object.entries(applied).map(([name, a]) => {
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

/** A fake fetch for /health and the migrations endpoint; records every call. */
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
  const fx = fixture(({ put }) => put("services/care/safety/migrations/20_next.up.sql"));
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /mode BLOCKING \(ci\/migration-guard\.json at the release\)/);
  assert.match(r.text, /care\/safety \(safety\): applied 19/);
  assert.match(r.text, /ALLOWED: no migration at or below an applied version \(2 databases\)/);
  assert.deepEqual(
    r.fetchCalls.map((c) => c.url),
    [`${BASE}/health`, `${BASE}${MIGRATIONS_PATH}`],
  );
});

test("below applied: safety 15 under applied 19 REFUSES the roll in blocking mode, naming service, file and version", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/15_paper_consent.up.sql"));
  const r = await guard(fx);
  assert.equal(r.code, 1);
  assert.match(
    r.text,
    /REFUSED care\/safety: 15_paper_consent\.up\.sql \(number 15\) is at or below the applied version 19 and is not in the deployed revision: Encore would skip it\. Renumber it to 20 or above\./,
  );
  assert.match(r.text, /REFUSE the roll of [0-9a-f]{10} to staging-gcp: 1 problem\(s\) above/);
});

test("duplicate of an applied number with another name (19_other vs the applied 19_m19) is refused too", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/19_other.up.sql"));
  const r = await guard(fx);
  assert.equal(r.code, 1);
  assert.match(r.text, /19_other\.up\.sql \(number 19\) is at or below the applied version 19/);
});

test("an applied migration edited afterwards is a warning, not a refusal (it never re-runs)", async () => {
  const fx = fixture(({ put }) =>
    put("services/care/safety/migrations/18_m18.up.sql", "-- edited\n"),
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
  const fx = fixture(({ put }) => put("services/care/safety/migrations/20_next.up.sql"));
  const r = await guard(fx, { applied: { safety: null, marketing: 50 } });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /care\/safety \(safety\): applied none/);
});

// ---- advisory vs blocking: ONE switch, in the release ---------------------------------------------------------------

test("advisory: the same refusal is a warning, the roll goes on (exit 0), and names the file and the next number", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/15_paper_consent.up.sql"), {
    mode: "advisory",
  });
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /mode ADVISORY/);
  assert.match(
    r.text,
    /WARNING \(advisory; blocking mode would refuse\): care\/safety: 15_paper_consent\.up\.sql \(number 15\) is at or below the applied version 19.*Renumber it to 20 or above\./,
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
    /mode ADVISORY \(no ci\/migration-guard\.json in the release \(default\)\)/,
  );
  const garbage = fixture(() => {}, { mode: "{ not json", deployedMode: "advisory" });
  const g = await guard(garbage, { env: {} });
  assert.equal(g.code, 1);
  assert.match(g.text, /mode BLOCKING \(ci\/migration-guard\.json is not JSON\)/);
  const unknown = fixture(() => {}, { mode: JSON.stringify({ mode: "warn" }) });
  const u = await guard(unknown, { env: {} });
  assert.equal(u.code, 1);
  assert.match(u.text, /has no "mode" of advisory or blocking/);
  assert.deepEqual(releaseMode(none.gitReader, none.release), {
    mode: "advisory",
    source: "no ci/migration-guard.json in the release (default)",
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
  const fx = fixture(({ put }) => put("services/care/safety/migrations/20_next.up.sql"));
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
  const [health, migrations, ...rest] = r.fetchCalls;
  assert.deepEqual(rest, []);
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
    ["https://staging.api.example.com/health", `https://staging.api.example.com${MIGRATIONS_PATH}`],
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
    /REFUSE the roll of e{10} to staging-gcp: git does not have the release commit, so its mode \(ci\/migration-guard\.json\) cannot be read/,
  );
});

test("a deploy can never be fed the answers: --applied and --deployed-sha need --dry-run; bad arguments are exit 2", async () => {
  const fx = fixture();
  const fed = await guard(fx, { args: ["--applied", "/dev/null"] });
  assert.equal(fed.code, 2);
  assert.match(fed.text, /--deployed-sha and --applied are for --dry-run only/);
  const fedSha = await guard(fx, { args: ["--deployed-sha", fx.release] });
  assert.equal(fedSha.code, 2);
  const r = await main(["--env", "Staging GCP", "--release", "abc"], {});
  assert.equal(r.code, 2);
  const tokenArg = await guard(fx, { args: ["--token", FAKE_TOKEN] });
  assert.equal(tokenArg.code, 2, "there is no token argument");
});

test("dry-run: hand-given deployed revision and applied versions, same verdicts and exit codes, nothing fetched", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/15_late.up.sql"));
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
  const fine = fixture(({ put }) => put("services/care/safety/migrations/21_ok.up.sql"));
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

test("never writes: two GETs, read-only git, and no file touched", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/20_next.up.sql"));
  const before = snapshot(fx.dir);
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(snapshot(fx.dir), before);
  assert.equal(r.fetchCalls.length, 2);
  for (const f of r.fetchCalls) assert.equal(f.init.method, "GET");
  for (const g of r.gitCalls)
    assert.ok(["rev-parse", "ls-tree", "grep", "cat-file"].includes(g), `git ${g}`);
});

test("never writes and never holds a database credential (source): no write call, no command, no DB login", () => {
  for (const f of ["migration-deploy-guard.mjs", "migration-order-lib.mjs"]) {
    const src = readFileSync(join(here, f), "utf8");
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
  const guardSrc = readFileSync(join(here, "migration-deploy-guard.mjs"), "utf8");
  assert.equal(guardSrc.includes("node:child_process"), false, "the guard runs no command itself");
});

test("no database credential path is left on the deploy paths (ENCORE_AUTH_KEY / encore db conn-uri removed)", () => {
  for (const f of [
    ".github/workflows/backend.yml",
    "tools/box/academorix-deploy",
    "tools/box/encore-login",
    "tools/box/deploy-guard-env",
    "tools/scripts/deploy-backend.sh",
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
  const guardAt = deploy.indexOf("node ci/scripts/migration-deploy-guard.mjs");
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
  const box = readFileSync(join(root, "tools/box/academorix-deploy"), "utf8");
  const g = box.indexOf("migration-deploy-guard.mjs");
  assert.ok(g > 0 && g < box.indexOf('log "ROLLOUT start'), "box: guard before ROLLOUT start");
  assert.match(box, /deploy-guard-env/);
  assert.match(box, /die "migration guard refused/);
  assert.match(box, /ci\/migration-guard\.json/);
  const hand = readFileSync(join(root, "tools/scripts/deploy-backend.sh"), "utf8");
  const h = hand.indexOf("node ci/scripts/migration-deploy-guard.mjs");
  assert.ok(
    h > 0 && h < hand.indexOf('echo "rolling out'),
    "hand deploy: guard before the rollout",
  );
  assert.match(hand, /--path=\/ci/);
});
