// Deploy-time migration-order guard (ACA-2851) with fakes only: a throwaway git repository for the release and the
// deployed revision, a fake `encore` / `psql` runner, a fake /health. No real environment, key or database.
// Threat model under test: no path lets a migration at or below an environment's applied version roll without a
// refusal; the guard fails closed when it cannot read (refuses, never skips); it never writes; no credential in output.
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
  main,
  pgEnvFromUri,
  READ_ONLY_PGOPTIONS,
  scrub,
  SQL_HAS_TABLE,
  SQL_VERSION,
} from "./migration-deploy-guard.mjs";
import { makeGit } from "./migration-order-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const temps = [];
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const FAKE_KEY = "fake-encore-auth-key-for-tests";
const FAKE_PASSWORD = "fake-db-password-for-tests";
const ENV = "staging-gcp";
const APP = "academorix-xt52";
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

/** deployed: safety 1, 18, 19 and marketing 50; release: whatever `change` adds on top. */
function fixture(change = () => {}) {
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
  const deployed = commit("deployed");
  change({ put, svc, rm: (p) => rmSync(join(dir, p)) });
  const release = commit("release");
  const appRoot = tmp("guard-app-");
  writeFileSync(join(appRoot, "encore.app"), JSON.stringify({ id: APP, lang: "typescript" }));
  return { dir, deployed, release, appRoot, gitReader: makeGit({ cwd: dir }) };
}

/**
 * A fake runner for `encore` and `psql`. `applied`: db → version | null (no table) | "fail-uri" | "fail-psql" |
 * "dirty:<n>". Records every call.
 */
function fakeRun(applied, { tools = true } = {}) {
  const calls = [];
  const run = (cmd, args, opts) => {
    calls.push({ cmd, args: [...args], env: { ...opts.env }, cwd: opts.cwd });
    if (cmd === "encore" && args[0] === "version")
      return tools
        ? { status: 0, stdout: "encore version v1.58.8\n", stderr: "" }
        : { status: 127, stdout: "", stderr: "spawnSync encore ENOENT" };
    if (cmd === "psql" && args[0] === "--version")
      return { status: 0, stdout: "psql (PostgreSQL) 16\n", stderr: "" };
    if (cmd === "encore" && args[0] === "db" && args[1] === "conn-uri") {
      const db = args[2];
      const a = applied[db];
      if (a === undefined || a === "fail-uri")
        return { status: 1, stdout: "", stderr: `error: database ${db} not reachable` };
      return {
        status: 0,
        stdout: `postgresql://reader:${FAKE_PASSWORD}@127.0.0.1:5432/${db}?sslmode=disable\n`,
        stderr: "",
      };
    }
    if (cmd === "psql") {
      const db = opts.env.PGDATABASE;
      const a = applied[db];
      const sql = args[args.indexOf("-c") + 1];
      if (a === "fail-psql")
        return {
          status: 2,
          stdout: "",
          stderr: `psql: error: connection to postgresql://reader:${FAKE_PASSWORD}@127.0.0.1:5432/${db} failed (password ${FAKE_PASSWORD})`,
        };
      if (sql === SQL_HAS_TABLE)
        return { status: 0, stdout: a === null ? "f\n" : "t\n", stderr: "" };
      if (sql === SQL_VERSION) {
        if (typeof a === "string" && a.startsWith("dirty:"))
          return { status: 0, stdout: `${a.slice(6)}|true\n`, stderr: "" };
        return { status: 0, stdout: `${a}|false\n`, stderr: "" };
      }
    }
    return { status: 99, stdout: "", stderr: `unexpected ${cmd} ${args.join(" ")}` };
  };
  return { run, calls };
}

function fakeFetch(revision, { status = 200 } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (revision instanceof Error) throw revision;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => ({ ok: true, revision }),
    };
  };
  return { fetch, calls };
}

async function guard(
  fx,
  {
    applied = { safety: 19, marketing: 50 },
    revision,
    args = [],
    env = { ENCORE_AUTH_KEY: FAKE_KEY, PATH: "/usr/bin:/bin" },
    tools = true,
    fetchStatus = 200,
  } = {},
) {
  const r = fakeRun(applied, { tools });
  const f = fakeFetch(revision === undefined ? fx.deployed : revision, { status: fetchStatus });
  const gitCalls = [];
  const git = (a, o) => {
    gitCalls.push(a[0]);
    return fx.gitReader(a, o);
  };
  const out = await main(
    ["--env", ENV, "--release", fx.release, "--app-root", fx.appRoot, ...args],
    { env, run: r.run, fetch: f.fetch, git },
  );
  return { ...out, text: out.lines.join("\n"), calls: r.calls, fetchCalls: f.calls, gitCalls };
}

// ---- fixtures: fine / below applied ---------------------------------------------------------------------------------

test("fine: a release adding migrations above every applied version may roll", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/20_next.up.sql"));
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /care\/safety \(safety\): applied 19/);
  assert.match(r.text, /ALLOWED: no migration at or below an applied version \(2 databases\)/);
  assert.equal(r.fetchCalls[0].url, `https://${ENV}-${APP}.encr.app/health`);
});

test("below applied: safety 15 under applied 19 REFUSES the roll, naming service, file and applied version", async () => {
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

test("applied above the deployed revision's highest (a rollout that ran a migration and failed): its number is refused", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/20_mine.up.sql"));
  const r = await guard(fx, { applied: { safety: 20, marketing: 50 } });
  assert.equal(r.code, 1);
  assert.match(r.text, /20_mine\.up\.sql \(number 20\) is at or below the applied version 20/);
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

// ---- fails closed ---------------------------------------------------------------------------------------------------

test("fails closed: no ENCORE_AUTH_KEY in the deploy environment refuses, and nothing is read from Encore", async () => {
  const fx = fixture();
  const r = await guard(fx, { env: { PATH: "/usr/bin:/bin" } });
  assert.equal(r.code, 1);
  assert.match(r.text, /REFUSE the roll .*no ENCORE_AUTH_KEY in the deploy environment/);
  assert.deepEqual(r.calls, []);
});

test("fails closed: an unreadable /health, a non-sha revision, or a revision git does not have refuses", async () => {
  const fx = fixture();
  const down = await guard(fx, { revision: new Error("connect ECONNREFUSED") });
  assert.equal(down.code, 1);
  assert.match(
    down.text,
    /cannot read the deployed revision from https:\/\/staging-gcp-academorix-xt52\.encr\.app\/health \(connect ECONNREFUSED\)/,
  );
  const http = await guard(fx, { fetchStatus: 503 });
  assert.equal(http.code, 1);
  assert.match(http.text, /answered HTTP 503/);
  const bad = await guard(fx, { revision: "dev" });
  assert.equal(bad.code, 1);
  assert.match(bad.text, /no full commit sha in "revision"/);
  const unknown = await guard(fx, { revision: "f".repeat(40) });
  assert.equal(unknown.code, 1);
  assert.match(unknown.text, /git does not have the deployed revision f{40}/);
});

test("fails closed: a database whose version cannot be read (conn-uri or psql fails) refuses, never skips", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/20_next.up.sql"));
  const uri = await guard(fx, { applied: { safety: "fail-uri", marketing: 50 } });
  assert.equal(uri.code, 1);
  assert.match(
    uri.text,
    /REFUSED care\/safety \(safety\): cannot read the applied version: encore db conn-uri exited 1: error: database safety not reachable/,
  );
  const psql = await guard(fx, { applied: { safety: 19, marketing: "fail-psql" } });
  assert.equal(psql.code, 1);
  assert.match(
    psql.text,
    /REFUSED comms\/marketing \(marketing\): cannot read the applied version: psql exited 2/,
  );
});

test("fails closed: dirty schema_migrations, no encore CLI, an unlinked app root, a folder with no database all refuse", async () => {
  const fx = fixture();
  const dirty = await guard(fx, { applied: { safety: "dirty:19", marketing: 50 } });
  assert.equal(dirty.code, 1);
  assert.match(dirty.text, /schema_migrations is marked dirty at version 19/);
  const noCli = await guard(fx, { tools: false });
  assert.equal(noCli.code, 1);
  assert.match(noCli.text, /encore is not available/);
  writeFileSync(join(fx.appRoot, "encore.app"), JSON.stringify({ id: "" }));
  const unlinked = await guard(fx);
  assert.equal(unlinked.code, 1);
  assert.match(unlinked.text, /is linked to '', not 'academorix-xt52'/);
  const orphan = fixture(({ put }) => put("services/care/loose/migrations/1_a.up.sql"));
  const unmapped = await guard(orphan);
  assert.equal(unmapped.code, 1);
  assert.match(unmapped.text, /REFUSED care\/loose: no `new SQLDatabase/);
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
});

test("dry-run: hand-given deployed revision and applied versions, same verdicts and exit codes", async () => {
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
  assert.deepEqual(r.calls, []);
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

// ---- never writes, never leaks ------------------------------------------------------------------------------------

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

test("never writes: only read commands, a read role, a read-only session, SELECTs, GET, and no file touched", async () => {
  const fx = fixture(({ put }) => put("services/care/safety/migrations/20_next.up.sql"));
  const before = [snapshot(fx.dir), snapshot(fx.appRoot)];
  const r = await guard(fx);
  assert.equal(r.code, 0, r.text);
  assert.deepEqual([snapshot(fx.dir), snapshot(fx.appRoot)], before);
  assert.ok(r.calls.length > 0);
  for (const c of r.calls) {
    if (c.cmd === "encore") {
      const ok =
        (c.args.length === 1 && c.args[0] === "version") ||
        (c.args.length === 5 &&
          c.args[0] === "db" &&
          c.args[1] === "conn-uri" &&
          c.args[3] === "--env" &&
          c.args[4] === ENV);
      assert.ok(ok, `encore ${c.args.join(" ")}`);
      for (const flag of ["--write", "--admin", "--superuser"])
        assert.equal(c.args.includes(flag), false);
    } else if (c.cmd === "psql") {
      if (c.args[0] === "--version") continue;
      assert.deepEqual(c.args.slice(0, 7), ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c"]);
      assert.ok([SQL_HAS_TABLE, SQL_VERSION].includes(c.args[7]), c.args[7]);
      assert.equal(c.args.length, 8);
      assert.equal(c.env.PGOPTIONS, READ_ONLY_PGOPTIONS);
      assert.equal(c.env.ENCORE_AUTH_KEY, undefined, "psql never sees the Encore key");
      assert.equal(
        c.args.join(" ").includes(FAKE_PASSWORD),
        false,
        "the password is never an argument",
      );
    } else assert.fail(`unexpected command ${c.cmd}`);
  }
  for (const f of r.fetchCalls) assert.equal(f.init.method, "GET");
  for (const g of r.gitCalls) assert.ok(["rev-parse", "ls-tree", "grep"].includes(g), `git ${g}`);
  // The SQL is read-only by construction.
  for (const sql of [SQL_HAS_TABLE, SQL_VERSION]) {
    assert.match(sql, /^SELECT /);
    assert.doesNotMatch(
      sql,
      /\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|TRUNCATE|GRANT|REVOKE|COPY|SET|CALL|DO)\b/i,
    );
  }
  assert.equal(READ_ONLY_PGOPTIONS, "-c default_transaction_read_only=on");
});

test("never writes (source): the guard and its library hold no file-writing call, no POST and no write flag", () => {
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
      '"--write"',
      '"--admin"',
      '"--superuser"',
    ])
      assert.equal(src.includes(banned), false, `${f} contains ${banned}`);
  }
});

test("no credential in output: the connection password and the Encore key never appear, even in a psql error", async () => {
  const fx = fixture();
  const r = await guard(fx, { applied: { safety: "fail-psql", marketing: 50 } });
  assert.equal(r.code, 1);
  assert.equal(r.text.includes(FAKE_PASSWORD), false, r.text);
  assert.equal(r.text.includes(FAKE_KEY), false);
  assert.match(r.text, /postgres:\/\/<redacted>/);
  assert.equal(
    scrub(`x postgresql://u:${FAKE_PASSWORD}@h/d y ${FAKE_PASSWORD}`, [FAKE_PASSWORD]),
    "x postgres://<redacted> y <redacted>",
  );
  assert.deepEqual(
    pgEnvFromUri(`postgresql://reader:${FAKE_PASSWORD}@127.0.0.1:6543/safety?sslmode=disable`),
    {
      PGHOST: "127.0.0.1",
      PGPORT: "6543",
      PGUSER: "reader",
      PGPASSWORD: FAKE_PASSWORD,
      PGDATABASE: "safety",
      PGOPTIONS: READ_ONLY_PGOPTIONS,
      PGCONNECT_TIMEOUT: "20",
      PGSSLMODE: "disable",
    },
  );
  assert.throws(
    () => pgEnvFromUri("mysql://x@y/z"),
    /did not print a postgres:\/\/ connection string/,
  );
});

// ---- wired in as a blocking step before every roll ------------------------------------------------------------------

test("wired: backend.yml runs the guard before the roll, blocking, with the Environment's ENCORE_AUTH_KEY", () => {
  const yml = readFileSync(join(here, "../../.github/workflows/backend.yml"), "utf8");
  const deploy = yml.slice(yml.indexOf("\n  deploy:\n"));
  const guardAt = deploy.indexOf("node ci/scripts/migration-deploy-guard.mjs");
  const rollAt = deploy.indexOf("name: Roll out ${{ inputs.sha || github.sha }}");
  assert.ok(guardAt > 0 && rollAt > guardAt, "the guard step comes before the roll-out step");
  const step = deploy.slice(deploy.lastIndexOf("- if:", guardAt), rollAt);
  assert.match(step, /ENCORE_AUTH_KEY: \$\{\{ secrets\.ENCORE_AUTH_KEY \}\}/);
  assert.match(step, /--release "\$SHA"/);
  assert.doesNotMatch(step, /continue-on-error|--dry-run|--applied|--deployed-sha|\|\| true/);
});

test("wired: the box deploy and the hand deploy run the guard before the rollout and stop on a refusal", () => {
  const box = readFileSync(join(here, "../../tools/box/academorix-deploy"), "utf8");
  const g = box.indexOf("migration-deploy-guard.mjs");
  assert.ok(g > 0 && g < box.indexOf('log "ROLLOUT start'), "box: guard before ROLLOUT start");
  assert.match(box, /die "migration guard refused/);
  assert.match(box, /--auth-key --/);
  const hand = readFileSync(join(here, "../../tools/scripts/deploy-backend.sh"), "utf8");
  const h = hand.indexOf("node ci/scripts/migration-deploy-guard.mjs");
  assert.ok(
    h > 0 && h < hand.indexOf('echo "rolling out'),
    "hand deploy: guard before the rollout",
  );
});
