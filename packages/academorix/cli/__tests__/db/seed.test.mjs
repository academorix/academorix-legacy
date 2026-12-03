// Academorix file contract:
// Purpose: proves the one seed command: its plan and refusals, the snapshot key, the parallel cap, and the local and cloud runs with every process faked (no Encore, no database, no network).
// Boundary: temporary folders under the OS temp directory; nothing outside them is written.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { mapLimit } from "../../src/core/db/functions/map-limit.function.mjs";
import { runCloudSeed } from "../../src/core/db/functions/seed-cloud.function.mjs";
import { runLocalSeed } from "../../src/core/db/functions/seed-local.function.mjs";
import { planSeed } from "../../src/core/db/functions/seed-plan.function.mjs";
import {
  diffCounts,
  parseCounts,
  pgEnv,
  pruneSnapshots,
  readManifest,
  snapshotDir,
} from "../../src/core/db/functions/seed-snapshot.function.mjs";
import {
  shapesSeededWorld,
  snapshotKey,
} from "../../src/core/db/functions/seed-snapshot-key.function.mjs";
import { commands } from "../../src/core/commands/index.mjs";

const scratch = mkdtempSync(join(tmpdir(), "db-seed-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const fresh = (name) => {
  const dir = join(scratch, name);
  mkdirSync(dir, { recursive: true });
  return dir;
};
const put = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
/** A connection URI built from parts, so no credential sits in the source as one literal. */
const uriOf = (user, password, host, port, database) => {
  const u = new URL("postgresql://localhost");
  u.username = user;
  u.password = password;
  u.hostname = host;
  u.port = port;
  u.pathname = `/${database}`;
  u.search = "?sslmode=disable";
  return u.toString();
};
const SNAP = "0123456789abcdef";
const FAKE = "fake-password-for-tests";
const io = () => {
  const out = [];
  const err = [];
  return { out: (l) => out.push(l), err: (l) => err.push(l), lines: out, errors: err };
};

// --- the plan -------------------------------------------------------------------------------------

test("the command is registered as `db seed`", () => {
  assert.ok(commands.some((c) => c.group === "db" && c.name === "seed"));
});

test("production, plain staging, the retired staging-gcp and unknown names are refused, none of them planned", () => {
  for (const env of ["prod", "production-aws", "production", "production-gcp"]) {
    const p = planSeed([env], {});
    assert.equal(p.kind, "refused", env);
    assert.equal(p.code, 1);
    assert.match(p.message, /never seeded/);
  }
  assert.equal(planSeed(["staging"], {}).code, 1);
  // ACA-3073: staging-gcp is retired (owner, 1 Dec: no GCP rolls).
  assert.equal(planSeed(["staging-gcp"], {}).code, 1);
  assert.match(planSeed(["staging-gcp"], {}).message, /staging-gcp is retired/);
  assert.equal(planSeed(["moon"], {}).code, 2);
  assert.equal(planSeed([], {}).code, 2);
  assert.equal(planSeed(["local", "staging-aws"], {}).code, 2);
});

test("local: the demo world, snapshot on unless --no-snapshot", () => {
  assert.deepEqual(planSeed(["local"], {}), { kind: "local", fresh: false, snapshot: true });
  assert.deepEqual(planSeed(["local"], { fresh: true, "no-snapshot": true }), {
    kind: "local",
    fresh: true,
    snapshot: false,
  });
  assert.equal(planSeed(["local"], { world: "review" }).kind, "refused");
  assert.equal(planSeed(["local"], { world: "testers" }).kind, "refused");
});

test("cloud: the arguments seed-env.sh gets for each world", () => {
  assert.deepEqual(planSeed(["staging-aws"], {}).argv, ["staging-aws"]);
  assert.deepEqual(planSeed(["staging-aws"], { fresh: true }).argv, ["staging-aws", "--reset"]);
  assert.deepEqual(planSeed(["staging-aws"], { world: "review" }).argv, [
    "staging-aws",
    "--world",
    "review",
  ]);
  assert.deepEqual(planSeed(["staging-aws"], { world: "testers" }).argv, [
    "staging-aws",
    "--testers",
    "add",
  ]);
  assert.deepEqual(planSeed(["staging-aws"], { world: "testers", remove: true }).argv, [
    "staging-aws",
    "--testers",
    "remove",
  ]);
});

test("cloud: a wipe never goes with review or testers; --remove and --no-snapshot are scoped", () => {
  assert.equal(planSeed(["staging-aws"], { world: "review", fresh: true }).kind, "refused");
  assert.equal(planSeed(["staging-aws"], { world: "testers", fresh: true }).kind, "refused");
  assert.equal(planSeed(["staging-aws"], { remove: true }).kind, "refused");
  assert.equal(planSeed(["staging-aws"], { "no-snapshot": true }).kind, "refused");
  assert.equal(planSeed(["staging-aws"], { world: "nope" }).kind, "refused");
});

// --- the key --------------------------------------------------------------------------------------

test("what shapes a seeded world: migrations, seeders, the seed folder, seed or demo files; never tests", () => {
  for (const yes of [
    "services/care/medical/src/database/migrations/3_x.up.sql",
    "services/care/medical/src/database/seeders/demo-data.seeder.ts",
    "services/platform/service-kit/seed/demo-world.ts",
    "services/platform/service-kit/seed/assets/site/coach-maya.webp",
    "services/pay/commerce/src/modules/commerce/actions/dev-seed-plan.ts",
    "services/scripts/seed-dev.mjs",
  ])
    assert.ok(shapesSeededWorld(yes), yes);
  for (const no of [
    "services/care/medical/src/database/seeders/demo-data.test.ts",
    "services/care/medical/src/modules/card.ts",
    "services/care/medical/README.md",
    "services/scripts/gen-client.mjs",
  ])
    assert.ok(!shapesSeededWorld(no), no);
});

test("the key follows a migration or seeder change and ignores anything else", () => {
  const root = fresh("key");
  put(root, "services/a/svc/src/database/migrations/1_a.up.sql", "create table t();");
  put(root, "services/a/svc/src/database/seeders/demo.seeder.ts", "export const x = 1;");
  put(root, "services/a/svc/src/other.ts", "export const y = 1;");
  put(root, "services/a/svc/src/__tests__/demo.test.ts", "x");
  put(root, "services/a/svc/node_modules/p/seeders/demo.ts", "x");
  const base = snapshotKey(root);
  assert.equal(base.files, 2);
  assert.match(base.key, /^[0-9a-f]{16}$/);
  assert.equal(snapshotKey(root).key, base.key, "stable");
  put(root, "services/a/svc/src/other.ts", "export const y = 2;");
  assert.equal(snapshotKey(root).key, base.key, "an unrelated file does not move it");
  put(root, "services/a/svc/src/database/seeders/demo.seeder.ts", "export const x = 2;");
  const changedSeeder = snapshotKey(root).key;
  assert.notEqual(changedSeeder, base.key);
  put(root, "services/a/svc/src/database/migrations/2_b.up.sql", "alter table t();");
  assert.notEqual(snapshotKey(root).key, changedSeeder);
});

// --- helpers --------------------------------------------------------------------------------------

test("mapLimit keeps the order, never runs more than the cap, and stops on the first failure", async () => {
  let running = 0;
  let peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    return n * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12]);
  assert.equal(peak, 2);
  const started = [];
  await assert.rejects(
    mapLimit([1, 2, 3, 4, 5], 1, async (n) => {
      started.push(n);
      if (n === 2) throw new Error("boom");
      return n;
    }),
    /boom/,
  );
  assert.deepEqual(started, [1, 2]);
});

test("a connection URI becomes PG variables; counts parse and diff by table", () => {
  assert.deepEqual(pgEnv(uriOf("encore", "fake p@ss", "127.0.0.1", "9500", "medical")), {
    PGHOST: "127.0.0.1",
    PGPORT: "9500",
    PGUSER: "encore",
    PGPASSWORD: "fake p@ss",
    PGDATABASE: "medical",
    PGSSLMODE: "disable",
  });
  assert.throws(() => pgEnv("postgresql://localhost/"), /not a connection URI/);
  const counts = parseCounts("public.b|2\npublic.a|1\n");
  assert.deepEqual(Object.keys(counts), ["public.a", "public.b"]);
  assert.deepEqual(diffCounts({ a: 1, b: 2 }, { a: 1, b: 3, c: 0 }), ["b", "c"]);
});

// --- the local run, every process faked -----------------------------------------------------------

/** A fake machine: databases hold row counts; pg_dump writes a file; pg_restore sets the counts back. */
function machine({ restoreBreaks = false } = {}) {
  const calls = [];
  const dbs = { medical: { "public.a": 3 }, safety: { "public.b": 5 } };
  const dumps = {};
  const exec = async (cmd, args, { env } = {}) => {
    calls.push([cmd, ...args]);
    if (args[0] === "--version") return { code: 0, stdout: "x", stderr: "" };
    if (cmd === "encore" && args[1] === "conn-uri")
      return { code: 0, stdout: `${uriOf("u", FAKE, "localhost", "5432", args[2])}\n`, stderr: "" };
    if (cmd === "pg_dump") {
      const file = args[args.indexOf("-f") + 1];
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `dump of ${env.PGDATABASE}`);
      dumps[env.PGDATABASE] = { ...dbs[env.PGDATABASE] };
      return { code: 0, stdout: "", stderr: "" };
    }
    if (cmd === "pg_restore") {
      dbs[env.PGDATABASE] = restoreBreaks ? { "public.z": 1 } : { ...dumps[env.PGDATABASE] };
      return { code: 0, stdout: "", stderr: "" };
    }
    if (cmd === "psql")
      return {
        code: 0,
        stdout: Object.entries(dbs[env.PGDATABASE])
          .map(([k, v]) => `${k}|${v}`)
          .join("\n"),
        stderr: "",
      };
    return { code: 1, stdout: "", stderr: `unexpected ${cmd}` };
  };
  return { exec, calls, dbs };
}

const localRun = (m, extra = {}) => {
  const out = io();
  const inheritedCalls = [];
  return {
    out,
    inheritedCalls,
    run: (plan, overrides = {}) =>
      runLocalSeed({
        repoRoot: extra.repoRoot,
        plan,
        io: out,
        env: { ACADEMORIX_SEED_CACHE: extra.cache, ...extra.env },
        yes: true,
        exec: m.exec,
        inherited: async (cmd, args) => {
          inheritedCalls.push([
            cmd,
            ...args.map((a) => (a.endsWith("seed-dev.mjs") ? "seed-dev.mjs" : a)),
          ]);
          return extra.seedCode ?? 0;
        },
        sleep: async () => {},
        clock: (() => {
          let t = 0;
          return () => (t += 1000);
        })(),
        names: ["medical", "safety"],
        key: SNAP,
        ...overrides,
      }),
  };
};

test("local: no snapshot yet -> reset, seed through the backend, dump every database", async () => {
  const cache = fresh("cache1");
  const m = machine();
  const r = localRun(m, { repoRoot: fresh("repo1"), cache });
  assert.equal(await r.run({ fresh: false, snapshot: true }), 0);
  assert.deepEqual(r.inheritedCalls, [
    ["encore", "db", "reset", "--all"],
    ["node", "seed-dev.mjs"],
  ]);
  const manifest = readManifest(snapshotDir(cache, SNAP), SNAP);
  assert.deepEqual(
    manifest.databases.map((d) => d.name),
    ["medical", "safety"],
  );
  assert.deepEqual(manifest.databases[0].counts, { "public.a": 3 });
  assert.ok(r.out.lines.some((l) => /written/.test(l)));
});

test("local: a matching snapshot is restored, no reset and no seed, counts checked", async () => {
  const cache = fresh("cache2");
  const m = machine();
  const first = localRun(m, { repoRoot: fresh("repo2"), cache });
  await first.run({ fresh: false, snapshot: true });
  m.dbs.medical = { "public.a": 99 }; // a developer's changes since
  const again = localRun(m, { repoRoot: fresh("repo2b"), cache });
  assert.equal(await again.run({ fresh: false, snapshot: true }), 0);
  assert.deepEqual(again.inheritedCalls, [], "no encore reset and no seed script");
  assert.deepEqual(m.dbs.medical, { "public.a": 3 });
  assert.ok(again.out.lines.some((l) => /every table holds the row count/.test(l)));
});

test("local: --fresh ignores the snapshot and writes a new one", async () => {
  const cache = fresh("cache3");
  const m = machine();
  await localRun(m, { repoRoot: fresh("repo3"), cache }).run({ fresh: false, snapshot: true });
  const r = localRun(m, { repoRoot: fresh("repo3b"), cache });
  assert.equal(await r.run({ fresh: true, snapshot: true }), 0);
  assert.deepEqual(
    r.inheritedCalls.map((c) => c[0]),
    ["encore", "node"],
  );
});

test("local: a restore that does not match the counts falls back to a full seed", async () => {
  const cache = fresh("cache4");
  await localRun(machine(), { repoRoot: fresh("repo4"), cache }).run({
    fresh: false,
    snapshot: true,
  });
  const bad = machine({ restoreBreaks: true });
  const r = localRun(bad, { repoRoot: fresh("repo4b"), cache });
  assert.equal(await r.run({ fresh: false, snapshot: true }), 0);
  assert.ok(r.out.errors.some((l) => /loading from scratch/.test(l)));
  assert.deepEqual(
    r.inheritedCalls.map((c) => c[0]),
    ["encore", "node"],
  );
});

test("local: a demo password means no restore and no snapshot written", async () => {
  const cache = fresh("cache5");
  const m = machine();
  const r = localRun(m, {
    repoRoot: fresh("repo5"),
    cache,
    env: { ACADEMORIX_DEMO_PASSWORD: "x".repeat(12) },
  });
  assert.equal(await r.run({ fresh: false, snapshot: true }), 0);
  assert.equal(existsSync(snapshotDir(cache, SNAP)), false);
  assert.ok(!m.calls.some((c) => c[0] === "pg_dump"));
  assert.ok(r.out.lines.some((l) => /ACADEMORIX_DEMO_PASSWORD is set/.test(l)));
});

test("local: --no-snapshot without --fresh seeds onto what is there (no reset)", async () => {
  const cache = fresh("cache6");
  const r = localRun(machine(), { repoRoot: fresh("repo6"), cache });
  assert.equal(await r.run({ fresh: false, snapshot: false }), 0);
  assert.deepEqual(r.inheritedCalls, [["node", "seed-dev.mjs"]]);
});

test("local: nothing is wiped until the person typed local", async () => {
  const cache = fresh("cache7");
  const m = machine();
  const out = io();
  const code = await runLocalSeed({
    repoRoot: fresh("repo7"),
    plan: { fresh: true, snapshot: true },
    io: out,
    env: { ACADEMORIX_SEED_CACHE: cache },
    exec: m.exec,
    inherited: async () => assert.fail("must not run"),
    isTty: false,
    names: ["medical"],
    key: SNAP,
  });
  assert.equal(code, 1);
  assert.match(out.errors.join("\n"), /not confirmed; nothing done/);
  const wrong = await runLocalSeed({
    repoRoot: fresh("repo7b"),
    plan: { fresh: true, snapshot: true },
    io: io(),
    env: { ACADEMORIX_SEED_CACHE: cache },
    exec: m.exec,
    inherited: async () => assert.fail("must not run"),
    ask: async () => "yes",
    isTty: true,
    names: ["medical"],
    key: SNAP,
  });
  assert.equal(wrong, 1);
});

test("local: a failed seed writes no snapshot and returns its exit code", async () => {
  const cache = fresh("cache8");
  const r = localRun(machine(), { repoRoot: fresh("repo8"), cache, seedCode: 1 });
  assert.equal(await r.run({ fresh: false, snapshot: true }), 1);
  assert.equal(existsSync(snapshotDir(cache, SNAP)), false);
});

test("local: a missing tool stops before anything is wiped", async () => {
  const out = io();
  const code = await runLocalSeed({
    repoRoot: fresh("repo9"),
    plan: { fresh: false, snapshot: true },
    io: out,
    env: { ACADEMORIX_SEED_CACHE: fresh("cache9") },
    yes: true,
    exec: async (cmd) => ({ code: cmd === "pg_dump" ? 127 : 0, stdout: "", stderr: "" }),
    inherited: async () => assert.fail("must not run"),
    names: [],
    key: SNAP,
  });
  assert.equal(code, 1);
  assert.match(out.errors.join("\n"), /pg_dump was not found/);
});

test("the snapshot never holds the connection password", async () => {
  const cache = fresh("cache10");
  const r = localRun(machine(), { repoRoot: fresh("repo10"), cache });
  await r.run({ fresh: false, snapshot: true });
  const manifest = readFileSync(join(snapshotDir(cache, SNAP), "manifest.json"), "utf8");
  assert.ok(!manifest.includes(FAKE));
  assert.ok(!r.out.lines.concat(r.out.errors).join("\n").includes(FAKE));
});

test("old snapshots are pruned by folder name only", () => {
  const root = fresh("prune");
  for (const n of ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb", "cccccccccccccccc"]) {
    mkdirSync(snapshotDir(root, n), { recursive: true });
    writeFileSync(join(snapshotDir(root, n), "manifest.json"), "{}");
  }
  mkdirSync(join(root, "seed-snapshots", "keep-me-not-a-key"), { recursive: true });
  const removed = pruneSnapshots(root, 2);
  assert.equal(removed.length, 1);
  assert.ok(existsSync(join(root, "seed-snapshots", "keep-me-not-a-key")));
});

// --- the cloud run --------------------------------------------------------------------------------

test("cloud: runs seed-env.sh with the plan's arguments, reports the time and the previous run", async () => {
  const cache = fresh("cloud");
  const plan = planSeed(["staging-aws"], {});
  const calls = [];
  const times = [0, 42_000, 0, 30_000];
  const clock = () => times.shift();
  const run = () => {
    const out = io();
    return {
      out,
      go: runCloudSeed({
        repoRoot: "/repo",
        plan,
        io: out,
        env: { ACADEMORIX_SEED_CACHE: cache },
        inherited: async (cmd, args) => {
          calls.push([cmd, ...args]);
          return 0;
        },
        clock,
        now: () => new Date("2026-12-01T20:00:00Z"),
      }),
    };
  };
  const first = run();
  assert.equal(await first.go, 0);
  assert.deepEqual(calls[0], [
    "bash",
    "/repo/packages/academorix/cli/src/core/scripts/deploy/seed-env.sh",
    "staging-aws",
  ]);
  assert.match(first.out.lines.join("\n"), /no earlier staging-aws demo run/);
  assert.match(first.out.lines.join("\n"), /finished in 42 s/);
  const second = run();
  assert.equal(await second.go, 0);
  assert.match(second.out.lines.join("\n"), /previous staging-aws demo run: 42 s/);
  assert.match(second.out.lines.join("\n"), /finished in 30 s \(previous 42 s\)/);
});

test("cloud: a failed run returns its exit code and records no time", async () => {
  const cache = fresh("cloud2");
  const out = io();
  const code = await runCloudSeed({
    repoRoot: "/repo",
    plan: planSeed(["staging-aws"], {}),
    io: out,
    env: { ACADEMORIX_SEED_CACHE: cache },
    inherited: async () => 1,
    clock: () => 0,
  });
  assert.equal(code, 1);
  assert.equal(existsSync(join(cache, "seed-times", "staging-aws-demo.json")), false);
});

test("seed-env.sh knows --world and refuses it with a wipe, testers or local", () => {
  const script = readFileSync(
    new URL("../../src/core/scripts/deploy/seed-env.sh", import.meta.url),
    "utf8",
  );
  assert.match(script, /--world\) world=/);
  assert.match(script, /body='\{"mode":"review"\}'/);
  assert.match(script, /--world review is its own cloud run/);
});
