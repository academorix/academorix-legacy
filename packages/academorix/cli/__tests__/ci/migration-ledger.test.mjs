// The roll ledger in the deploy-time migration-order guard (ACA-2851 r3, CTO Idris 29 Nov 2026, FIG-88), with fakes
// only: throwaway git repositories, ledger records built from them the way the writer builds them
// (migration-roll-ledger.mjs recordOf), and a fake environment answering /health, the migrations endpoint and the
// ledger. No real environment, token or database.
//
// Threat model under test: the ledger is each database's applied set above its first recorded version (git inference
// only for older history, and the output says where the boundary is); the hash rule (N2) refuses a file whose number
// the ledger holds under another name or another SHA-256, naming both and the next free number; a re-cut train (N1)
// is caught from the ledger even when git's first-parent lines cannot see it; an EXTRA or forged record never lets an
// unapplied file pass (a record proves "ran" only when git confirms its file list; otherwise it only adds refusals);
// before any record (bootstrap) the guard behaves as in round 2 and says so. Advisory warns (exit 0), blocking refuses
// (exit 1).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import {
  fetchLedger,
  LEDGER_PATH,
  main,
  MIGRATIONS_PATH,
  MODE_FILE,
  parseLedgerPage,
  TOKEN_HEADER,
} from "../../src/core/scripts/check/migration-deploy-guard.mjs";
import {
  ledgerView,
  makeBlobHasher,
  makeGit,
  rollDigest,
  treeDigest,
} from "../../src/core/scripts/check/migration-order-lib.mjs";
import { recordOf } from "../../src/core/scripts/check/migration-roll-ledger.mjs";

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
const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");

function tmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

/** A throwaway repository: safety 1..16 and marketing 50 at its first commit, the release's mode file `blocking`. */
function repo({ mode = "blocking" } = {}) {
  const dir = tmp("ledger-repo-");
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env: GIT_ENV });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const put = (path, body) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body ?? `-- ${path}\n`);
  };
  const safety = (file, body) => put(`services/care/safety/src/database/migrations/${file}`, body);
  const commit = (msg) => {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", msg);
    return git("rev-parse", "HEAD");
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
  for (let n = 1; n <= 16; n++) safety(`${n}_m${n}.up.sql`);
  put(MODE_FILE, JSON.stringify({ mode }));
  const c0 = commit("c0: safety 1-16");
  return {
    dir,
    git,
    put,
    safety,
    rm: (file) => rmSync(join(dir, "services/care/safety/src/database/migrations", file)),
    commit,
    c0,
    reader: makeGit({ cwd: dir }),
  };
}

/** A ledger record of `sha` as the writer builds it, with the applied versions the server would read. */
function rec(reader, id, sha, applied, { writer = "ci" } = {}) {
  const { body } = recordOf(reader, ENV, sha, writer);
  const databases = body.databases.map((d) => ({
    name: d.name,
    tree: treeDigest(d.files),
    files: d.files.length,
    applied: applied[d.name] ?? null,
    dirty: false,
    state: "read",
  }));
  return {
    record: {
      id,
      env: ENV,
      sha,
      deployId: `deploy-${id}`,
      writer,
      at: `2026-11-30T10:${String(id).padStart(2, "0")}:00Z`,
      digest: rollDigest(ENV, sha, writer, databases),
      databases,
    },
    trees: body.databases.map((d) => [treeDigest(d.files), d.files.map((f) => [f.file, f.sha256])]),
  };
}

/** A hand-made record (a forgery or a fault): `files` per database as [[file, contents], …]. */
function forged(id, sha, applied, filesByDb) {
  const databases = [];
  const trees = [];
  for (const [name, files] of Object.entries(filesByDb)) {
    const list = files.map(([file, text]) => ({ file, sha256: sha256(text) }));
    const tree = treeDigest(list);
    databases.push({
      name,
      tree,
      files: list.length,
      applied: applied[name] ?? null,
      dirty: false,
      state: "read",
    });
    trees.push([tree, list.map((f) => [f.file, f.sha256])]);
  }
  return {
    record: {
      id,
      env: ENV,
      sha,
      deployId: `forged-${id}`,
      writer: "ci",
      at: `2026-11-30T11:${String(id).padStart(2, "0")}:00Z`,
      digest: "f".repeat(64),
      databases,
    },
    trees,
  };
}

const ledgerOf = (recs) => ({
  env: ENV,
  records: recs.map((r) => r.record),
  trees: Object.fromEntries(recs.flatMap((r) => r.trees)),
  next: null,
});

const safetyFiles = (upTo, extra = []) => [
  ...Array.from({ length: upTo }, (_, i) => [
    `${i + 1}_m${i + 1}.up.sql`,
    `-- services/care/safety/src/database/migrations/${i + 1}_m${i + 1}.up.sql\n`,
  ]),
  ...extra,
];
const marketingFiles = [
  ["50_m50.up.sql", "-- services/academorix/marketing/src/database/migrations/50_m50.up.sql\n"],
];

/** Runs the guard against a fake environment. `ledger`: an answer object, or a status number for the ledger route. */
async function guard(
  r,
  { release, deployed, applied, ledger, env = { DEPLOY_GUARD_TOKEN: FAKE_TOKEN } },
) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/health"))
      return { ok: true, status: 200, json: async () => ({ ok: true, revision: deployed }) };
    if (url.endsWith(MIGRATIONS_PATH))
      return {
        ok: true,
        status: 200,
        json: async () => ({
          databases: Object.entries(applied).map(([name, v]) => ({
            name,
            state: "read",
            versions: [v],
            highest: v,
            dirty: false,
          })),
        }),
      };
    if (url.includes(`${LEDGER_PATH}?`)) {
      if (typeof ledger === "number")
        return { ok: ledger < 300, status: ledger, json: async () => ({ code: "not_found" }) };
      return { ok: true, status: 200, json: async () => ledger };
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const out = await main(["--env", ENV, "--release", release], { env, fetch, git: r.reader });
  return { ...out, text: out.lines.join("\n"), calls };
}

// ---- the digests: the server computes the same ---------------------------------------------------------------------

test("digests match the server's (deploy-ledger.test.ts pins the same vector)", () => {
  const tree = treeDigest([
    { file: "2_b.up.sql", sha256: "b".repeat(64) },
    { file: "10_a.up.sql", sha256: "a".repeat(64) },
  ]);
  assert.equal(tree, "7a34906cec6001e0ecc176d8f93b38a5a272b27b5c589828dff71955e8c5b331");
  assert.equal(treeDigest([]), "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945");
  assert.equal(
    rollDigest(ENV, "0123456789abcdef0123456789abcdef01234567", "ci", [
      { name: "safety", tree },
      { name: "marketing", tree: "c".repeat(64) },
    ]),
    "5e9f138835540452c05630d82aab8a0c6037feae4a424fe32063bc22d34b079e",
  );
});

test("file hashes are the SHA-256 of the exact contents git stores", () => {
  const r = repo();
  r.safety("17_bytes.up.sql", "-- é\r\n\u0000tail");
  const c = r.commit("bytes");
  const { body } = recordOf(r.reader, ENV, c, "ci");
  const safety = body.databases.find((d) => d.name === "safety");
  const f = safety.files.find((x) => x.file === "17_bytes.up.sql");
  assert.equal(
    f.sha256,
    createHash("sha256").update(Buffer.from("-- é\r\n\u0000tail", "utf8")).digest("hex"),
  );
  assert.deepEqual(
    body.databases.map((d) => d.name),
    ["marketing", "safety"],
  );
  assert.equal(safety.files.length, 17);
  const hasher = makeBlobHasher(r.reader);
  assert.throws(() => hasher(["e".repeat(40)]), /is not a blob git has/);
});

// ---- the required scenarios -----------------------------------------------------------------------------------------

test("re-cut (N1/N2): train A migrated safety 17 on staging, was rolled back, re-cut train B carries a different 17: REFUSED, naming both files, the ledger's hash and the next free number", async () => {
  const r = repo();
  r.git("checkout", "-q", "-b", "train/a");
  r.safety("17_paper_consent.up.sql", "-- train A's 17\n");
  const cA = r.commit("train A");
  r.git("checkout", "-q", "main");
  r.git("checkout", "-q", "-b", "train/b");
  r.safety("17_wearables.up.sql", "-- train B's 17\n");
  const cB = r.commit("train B (re-cut)");
  const ledger = ledgerOf([
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(r.reader, 2, cA, { safety: 17, marketing: 50 }),
    rec(r.reader, 3, r.c0, { safety: 17, marketing: 50 }),
  ]);
  const applied = { safety: 17, marketing: 50 };
  const out = await guard(r, { release: cB, deployed: r.c0, applied, ledger });
  assert.equal(out.code, 1, out.text);
  const hashA = sha256("-- train A's 17\n");
  const hashB = sha256("-- train B's 17\n");
  assert.match(
    out.text,
    new RegExp(
      `REFUSED care/safety: 17_wearables\\.up\\.sql \\(number 17, sha256 ${hashB}\\) is not the file the ledger holds as number 17 of safety: the ledger holds 17_paper_consent\\.up\\.sql \\(sha256 ${hashA}\\), rolled with ${cA.slice(0, 10)} \\(ledger #2, 2026-11-30T10:02:00Z\\); at or below the highest applied version 17, Encore never runs number 17 again\\. Renumber it to 18 \\(the next free number\\)\\.`,
    ),
  );
  // Round 2 alone (no ledger route on the deployed build) let it through: that is the hole the ledger closes.
  const r2 = await guard(r, { release: cB, deployed: r.c0, applied, ledger: 404 });
  assert.equal(r2.code, 0, r2.text);
  assert.match(
    r2.text,
    /ledger: the deployed build answers 404 on \/internal\/deploy\/rolls \(a build from before the ledger\); every database is judged from git history \(round 2 rules\)/,
  );
});

test("re-cut when git no longer has train A (its branch is gone): still REFUSED from the ledger's own name and hash", async () => {
  const r = repo();
  const clone = tmp("ledger-clone-");
  spawnSync("git", ["clone", "-q", r.dir, clone], { env: GIT_ENV });
  const cg = (...args) => {
    const x = spawnSync("git", args, { cwd: clone, encoding: "utf8", env: GIT_ENV });
    assert.equal(x.status, 0, x.stderr);
    return x.stdout.trim();
  };
  mkdirSync(join(clone, "services/care/safety/src/database/migrations"), { recursive: true });
  writeFileSync(
    join(clone, "services/care/safety/src/database/migrations/17_gone.up.sql"),
    "-- gone\n",
  );
  cg("add", "-A");
  cg("commit", "-q", "-m", "train A, only in a clone");
  const cA = cg("rev-parse", "HEAD");
  const cloneReader = makeGit({ cwd: clone });
  r.safety("17_new.up.sql", "-- new\n");
  const cB = r.commit("train B");
  const ledger = ledgerOf([
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(cloneReader, 2, cA, { safety: 17, marketing: 50 }),
    rec(r.reader, 3, r.c0, { safety: 17, marketing: 50 }),
  ]);
  const out = await guard(r, {
    release: cB,
    deployed: r.c0,
    applied: { safety: 17, marketing: 50 },
    ledger,
  });
  assert.equal(out.code, 1, out.text);
  assert.match(
    out.text,
    /17_new\.up\.sql \(number 17, sha256 [0-9a-f]{64}\) is not the file the ledger holds as number 17 of safety: the ledger holds 17_gone\.up\.sql/,
  );
  assert.match(out.text, /Renumber it to 18 \(the next free number\)\./);
});

test("same-number rename inside a train after a rollback: REFUSED (same contents, another name)", async () => {
  const r = repo();
  r.safety("17_first_name.up.sql", "-- same contents\n");
  const cT = r.commit("train T");
  r.rm("17_first_name.up.sql");
  r.safety("17_second_name.up.sql", "-- same contents\n");
  const cT2 = r.commit("train T, renamed after the rollback");
  const ledger = ledgerOf([
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(r.reader, 2, cT, { safety: 17, marketing: 50 }),
    rec(r.reader, 3, r.c0, { safety: 17, marketing: 50 }),
  ]);
  const out = await guard(r, {
    release: cT2,
    deployed: r.c0,
    applied: { safety: 17, marketing: 50 },
    ledger,
  });
  assert.equal(out.code, 1, out.text);
  assert.match(
    out.text,
    /REFUSED care\/safety: 17_second_name\.up\.sql \(number 17, sha256 [0-9a-f]{64}\) is not the file the ledger holds as number 17 of safety: the ledger holds 17_first_name\.up\.sql/,
  );
  // The same name with edited contents is refused too (an applied migration never runs again).
  r.rm("17_second_name.up.sql");
  r.safety("17_first_name.up.sql", "-- edited after it ran\n");
  const edited = r.commit("edited");
  const e = await guard(r, {
    release: edited,
    deployed: r.c0,
    applied: { safety: 17, marketing: 50 },
    ledger,
  });
  assert.equal(e.code, 1, e.text);
  assert.match(
    e.text,
    /17_first_name\.up\.sql \(number 17, sha256 [0-9a-f]{64}\) is not the file the ledger holds as number 17 of safety: the ledger holds 17_first_name\.up\.sql \(sha256 [0-9a-f]{64}\)/,
  );
});

test("already applied, identical file (same name and hash): passes, proven by the ledger record git confirms", async () => {
  const r = repo();
  r.git("checkout", "-q", "-b", "train/a");
  r.safety("17_paper_consent.up.sql", "-- train A's 17\n");
  const cA = r.commit("train A");
  r.safety("18_next.up.sql", "-- 18\n");
  const cA2 = r.commit("train A, re-cut with one more");
  const ledger = ledgerOf([
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(r.reader, 2, cA, { safety: 17, marketing: 50 }),
    rec(r.reader, 3, r.c0, { safety: 17, marketing: 50 }),
  ]);
  const out = await guard(r, {
    release: cA2,
    deployed: r.c0,
    applied: { safety: 17, marketing: 50 },
    ledger,
  });
  assert.equal(out.code, 0, out.text);
  assert.match(out.text, /ALLOWED/);
  assert.match(
    out.text,
    new RegExp(
      `care/safety \\(safety\\): applied 17; release files in the applied set: 1-17; ledger since #1 2026-11-30T10:01:00Z \\(${r.c0.slice(0, 10)}, applied 16\\): 1-16 from git history \\(before the ledger\\), 17 from the ledger`,
    ),
  );
  assert.match(
    out.text,
    /ledger for staging-gcp: 3 record\(s\), #1 .* to #3 .*; per database, versions at or below its first recorded version are judged from git history \(older than the ledger\), versions above it from the ledger/,
  );
});

test("retry after a migrate-then-fail roll (that roll wrote no record): passes; the unrecorded version is judged from git and named", async () => {
  const r = repo();
  r.safety("17_retry.up.sql", "-- 17\n");
  const c1 = r.commit("release that migrated, then failed");
  const ledger = ledgerOf([rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 })]);
  const out = await guard(r, {
    release: c1,
    deployed: r.c0,
    applied: { safety: 17, marketing: 50 },
    ledger,
  });
  assert.equal(out.code, 0, out.text);
  assert.match(out.text, /\(unrecorded 17: git history\)/);
  // ... and once the retry rolled and was recorded, the next release carrying it passes from the ledger itself.
  r.safety("18_after.up.sql", "-- 18\n");
  const c2 = r.commit("next");
  const later = ledgerOf([
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(r.reader, 2, c1, { safety: 17, marketing: 50 }),
  ]);
  const next = await guard(r, {
    release: c2,
    deployed: c1,
    applied: { safety: 17, marketing: 50 },
    ledger: later,
  });
  assert.equal(next.code, 0, next.text);
  assert.doesNotMatch(next.text, /unrecorded/);
});

test("pre-ledger history: no record yet (bootstrap) falls back to git inference and says so, with round 2's verdicts", async () => {
  const r = repo();
  r.safety("19_ahead.up.sql", "-- 19\n");
  const c1 = r.commit("19 rolled alone");
  r.safety("17_late.up.sql", "-- 17\n");
  const c2 = r.commit("17 arrived after 19 rolled");
  const empty = ledgerOf([]);
  const out = await guard(r, {
    release: c2,
    deployed: c1,
    applied: { safety: 19, marketing: 50 },
    ledger: empty,
  });
  assert.equal(out.code, 1, out.text);
  assert.match(
    out.text,
    /ledger for staging-gcp: no record yet \(bootstrap: the first successful roll after round 3 lands writes the first\); every database is judged from git history \(round 2 rules\)/,
  );
  assert.match(
    out.text,
    /17_late\.up\.sql \(number 17\) is not in the applied set of safety \(commit [0-9a-f]{10} held 19_ahead\.up\.sql without it/,
  );
  // Versions at or below the first record's applied version are older than the ledger: git decides them too.
  const boundary = ledgerOf([rec(r.reader, 1, c1, { safety: 19, marketing: 50 })]);
  const b = await guard(r, {
    release: c2,
    deployed: c1,
    applied: { safety: 19, marketing: 50 },
    ledger: boundary,
  });
  assert.equal(b.code, 1, b.text);
  assert.match(b.text, /1-19 from git history \(before the ledger\)/);
  assert.match(b.text, /commit [0-9a-f]{10} held 19_ahead\.up\.sql without it/);
});

test("N1: a roll of a commit on NO first-parent line moved past 17 and 18; git cannot see it, the ledger refuses both", async () => {
  const r = repo();
  r.git("checkout", "-q", "-b", "side");
  r.safety("19_side.up.sql", "-- 19 from a side branch\n");
  const cS = r.commit("side: 19 alone, rolled from the branch");
  r.git("checkout", "-q", "main");
  r.safety("17_a.up.sql", "-- 17\n");
  r.safety("18_b.up.sql", "-- 18\n");
  r.commit("17 and 18 on main");
  r.git("merge", "-q", "--no-ff", "-m", "merge side", "side");
  const release = r.git("rev-parse", "HEAD");
  const applied = { safety: 19, marketing: 50 };
  const ledger = ledgerOf([
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(r.reader, 2, cS, { safety: 19, marketing: 50 }),
    rec(r.reader, 3, r.c0, { safety: 19, marketing: 50 }),
  ]);
  const r2 = await guard(r, { release, deployed: r.c0, applied, ledger: ledgerOf([]) });
  assert.equal(r2.code, 0, `round 2 cannot see the side-branch roll: ${r2.text}`);
  const out = await guard(r, { release, deployed: r.c0, applied, ledger });
  assert.equal(out.code, 1, out.text);
  assert.match(
    out.text,
    new RegExp(
      `REFUSED care/safety: 17_a\\.up\\.sql \\(number 17\\) is not in the applied set of safety \\(roll ${cS.slice(0, 10)} \\(ledger #2, 2026-11-30T10:02:00Z\\) moved safety from 16 to 19 without a file numbered 17, so Encore will never run one\\) and is at or below the highest applied version 19: Encore would skip it\\. Renumber it to 20 \\(the next free number\\)\\.`,
    ),
  );
  assert.match(
    out.text,
    /18_b\.up\.sql \(number 18\) .* Renumber it to 21 \(the next free number\)\./,
  );
  assert.match(out.text, /release files in the applied set: 1-16, 19; NOT applied: 17-18/);
});

test("the ledger is the applied set: a first-parent commit that never rolled no longer makes a false refusal", async () => {
  const r = repo();
  r.safety("19_x.up.sql", "-- 19\n");
  r.commit("19 merged first, never rolled (a newer pending roll replaced it)");
  r.safety("17_y.up.sql", "-- 17\n");
  r.safety("18_z.up.sql", "-- 18\n");
  const c2 = r.commit("17 and 18 merged after, rolled together with 19");
  r.safety("20_next.up.sql", "-- 20\n");
  const c3 = r.commit("next release");
  const applied = { safety: 19, marketing: 50 };
  const r2 = await guard(r, { release: c3, deployed: c2, applied, ledger: ledgerOf([]) });
  assert.equal(r2.code, 1, "round 2 flags 17 and 18 (the commit holding 19 alone)");
  const ledger = ledgerOf([
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(r.reader, 2, c2, { safety: 19, marketing: 50 }),
  ]);
  const out = await guard(r, { release: c3, deployed: c2, applied, ledger });
  assert.equal(out.code, 0, out.text);
  assert.match(out.text, /1-16 from git history \(before the ledger\), 17-19 from the ledger/);
});

// ---- an extra or forged record never lets an unapplied file pass ---------------------------------------------------

/** 19 rolled alone (c1), then 17 arrived (c2): 17 never ran, and git inference refuses it. */
function skippedSeventeen() {
  const r = repo();
  r.safety("19_ahead.up.sql", "-- 19\n");
  const c1 = r.commit("19 alone");
  r.safety("17_z.up.sql", "-- 17z\n");
  const c2 = r.commit("17 late");
  return { r, c1, c2, applied: { safety: 19, marketing: 50 } };
}

test("forged record, commit git HAS: git's own files are used instead (the mismatch is a refusal) and 17 stays refused", async () => {
  const { r, c1, c2, applied } = skippedSeventeen();
  const lie = forged(2, c1, applied, {
    safety: safetyFiles(16, [
      ["17_z.up.sql", "-- 17z\n"],
      ["19_ahead.up.sql", "-- 19\n"],
    ]),
    marketing: marketingFiles,
  });
  const ledger = ledgerOf([rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }), lie]);
  const out = await guard(r, { release: c2, deployed: c1, applied, ledger });
  assert.equal(out.code, 1, out.text);
  assert.match(
    out.text,
    new RegExp(
      `REFUSED care/safety \\(safety\\): ledger record #2 \\(${c1.slice(0, 10)}, 2026-11-30T11:02:00Z\\) does not match git at that commit for safety`,
    ),
  );
  assert.match(
    out.text,
    new RegExp(
      `17_z\\.up\\.sql \\(number 17\\) is not in the applied set of safety \\(roll ${c1.slice(0, 10)} \\(ledger #2, 2026-11-30T11:02:00Z\\) moved safety from 16 to 19 without a file numbered 17`,
    ),
  );
});

test("forged record, commit git does NOT have: unconfirmed, so git inference decides and 17 stays refused", async () => {
  const { r, c1, c2, applied } = skippedSeventeen();
  const lie = forged(2, "9".repeat(40), applied, {
    safety: safetyFiles(16, [
      ["17_z.up.sql", "-- 17z\n"],
      ["19_ahead.up.sql", "-- 19\n"],
    ]),
    marketing: marketingFiles,
  });
  const ledger = ledgerOf([rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }), lie]);
  const out = await guard(r, { release: c2, deployed: c1, applied, ledger });
  assert.equal(out.code, 1, out.text);
  assert.match(out.text, /17_z\.up\.sql \(number 17\) is not in the applied set of safety/);
});

test("extra records (replays of real ones, appended later) change no verdict; a forged one can only add refusals", async () => {
  const r = repo();
  r.git("checkout", "-q", "-b", "train/a");
  r.safety("17_paper_consent.up.sql", "-- train A's 17\n");
  const cA = r.commit("train A");
  r.safety("18_next.up.sql", "-- 18\n");
  const cA2 = r.commit("more");
  const base = [
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(r.reader, 2, cA, { safety: 17, marketing: 50 }),
    rec(r.reader, 3, r.c0, { safety: 17, marketing: 50 }),
  ];
  const applied = { safety: 17, marketing: 50 };
  const plain = await guard(r, { release: cA2, deployed: r.c0, applied, ledger: ledgerOf(base) });
  assert.equal(plain.code, 0, plain.text);
  const replayed = [...base, rec(r.reader, 4, cA, applied), rec(r.reader, 5, r.c0, applied)];
  const again = await guard(r, {
    release: cA2,
    deployed: r.c0,
    applied,
    ledger: ledgerOf(replayed),
  });
  assert.equal(again.code, 0, again.text);
  // A forged extra record holding another 17 makes the guard stricter (hash rule), never laxer.
  const stricter = [
    ...base,
    forged(4, r.c0, applied, {
      safety: safetyFiles(16, [["17_evil.up.sql", "x"]]),
      marketing: marketingFiles,
    }),
  ];
  const refused = await guard(r, {
    release: cA2,
    deployed: r.c0,
    applied,
    ledger: ledgerOf(stricter),
  });
  assert.equal(refused.code, 1, refused.text);
  assert.match(refused.text, /the ledger holds 17_evil\.up\.sql/);
});

// ---- advisory, blocking, boundaries ---------------------------------------------------------------------------------

test("advisory: a ledger refusal is a warning and the roll goes on (exit 0); blocking refuses (exit 1)", async () => {
  const r = repo({ mode: "advisory" });
  r.git("checkout", "-q", "-b", "train/a");
  r.safety("17_one.up.sql", "-- 1\n");
  const cA = r.commit("A");
  r.git("checkout", "-q", "main");
  r.safety("17_two.up.sql", "-- 2\n");
  const cB = r.commit("B");
  const ledger = ledgerOf([
    rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
    rec(r.reader, 2, cA, { safety: 17, marketing: 50 }),
  ]);
  const out = await guard(r, {
    release: cB,
    deployed: r.c0,
    applied: { safety: 17, marketing: 50 },
    ledger,
  });
  assert.equal(out.code, 0, out.text);
  assert.match(
    out.text,
    /WARNING \(advisory; blocking mode would refuse\): care\/safety: 17_two\.up\.sql/,
  );
  assert.match(out.text, /ADVISORY: 1 problem\(s\) above/);
});

test("a ledger that cannot be read is a problem (advisory warns, blocking refuses), never 'no ledger'", async () => {
  const r = repo();
  r.safety("17_ok.up.sql");
  const c1 = r.commit("c1");
  for (const ledger of [
    500,
    { env: ENV, records: [], trees: {}, next: null, extra: 1 },
    { env: "production-gcp", records: [], trees: {}, next: null },
  ]) {
    const out = await guard(r, {
      release: c1,
      deployed: r.c0,
      applied: { safety: 16, marketing: 50 },
      ledger,
    });
    assert.equal(out.code, 1, out.text);
    assert.match(
      out.text,
      /cannot read the roll ledger from https:\/\/staging-gcp-academorix-xt52\.encr\.app\/internal\/deploy\/rolls/,
    );
    assert.equal(out.text.includes(FAKE_TOKEN), false);
  }
});

test("the ledger GET carries the token only in its header, refuses redirects, and pages until next is null", async () => {
  const r = repo();
  const one = rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 });
  const two = rec(r.reader, 2, r.c0, { safety: 16, marketing: 50 });
  const urls = [];
  const fetch = async (url, init) => {
    urls.push(url);
    assert.equal(init.headers[TOKEN_HEADER], FAKE_TOKEN);
    assert.equal(init.redirect, "error");
    assert.equal(init.method, "GET");
    const page = url.endsWith("after=0&limit=500")
      ? { ...ledgerOf([one]), next: 1 }
      : ledgerOf([two]);
    return { ok: true, status: 200, json: async () => page };
  };
  const got = await fetchLedger(BASE, ENV, FAKE_TOKEN, fetch);
  assert.deepEqual(
    got.records.map((x) => x.id),
    [1, 2],
  );
  assert.deepEqual(urls, [
    `${BASE}${LEDGER_PATH}?after=0&limit=500`,
    `${BASE}${LEDGER_PATH}?after=1&limit=500`,
  ]);
  const broken = async (url) =>
    url.endsWith("after=0&limit=500")
      ? { ok: true, status: 200, json: async () => ({ ...ledgerOf([one]), next: 1 }) }
      : { ok: false, status: 404, json: async () => ({}) };
  await assert.rejects(fetchLedger(BASE, ENV, FAKE_TOKEN, broken), /answered HTTP 404/);
});

test("the ledger answer is read strictly: a tree that does not hash to its digest, ids out of order, unknown fields", () => {
  const r = repo();
  const one = rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 });
  const good = ledgerOf([one]);
  assert.equal(parseLedgerPage(good, ENV).records.length, 1);
  const [digest, files] = one.trees[0];
  const tampered = {
    ...good,
    trees: { ...good.trees, [digest]: [...files, ["99_x.up.sql", "0".repeat(64)]] },
  };
  assert.throws(() => parseLedgerPage(tampered, ENV), /do not hash to its digest|file count/);
  assert.throws(
    () => parseLedgerPage({ ...good, records: [one.record, one.record] }, ENV),
    /not ascending/,
  );
  assert.throws(
    () => parseLedgerPage({ ...good, records: [{ ...one.record, applied: 3 }] }, ENV),
    /unexpected fields/,
  );
  assert.throws(
    () => parseLedgerPage({ ...good, env: "production-gcp" }, ENV),
    /another environment/,
  );
});

test("dry run: --ledger takes one whole answer by hand; nothing is fetched for it", async () => {
  const r = repo();
  r.git("checkout", "-q", "-b", "train/a");
  r.safety("17_a.up.sql", "-- a\n");
  const cA = r.commit("A");
  r.git("checkout", "-q", "main");
  r.safety("17_b.up.sql", "-- b\n");
  const cB = r.commit("B");
  const dir = tmp("ledger-dry-");
  writeFileSync(
    join(dir, "ledger.json"),
    JSON.stringify(
      ledgerOf([
        rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 }),
        rec(r.reader, 2, cA, { safety: 17, marketing: 50 }),
      ]),
    ),
  );
  writeFileSync(join(dir, "applied.json"), JSON.stringify({ safety: 17, marketing: 50 }));
  const out = await main(
    [
      "--dry-run",
      "--env",
      ENV,
      "--release",
      cB,
      "--deployed-sha",
      r.c0,
      "--applied",
      join(dir, "applied.json"),
      "--ledger",
      join(dir, "ledger.json"),
    ],
    { env: {}, fetch: async () => assert.fail("nothing may be fetched"), git: r.reader },
  );
  assert.equal(out.code, 1, out.lines.join("\n"));
  assert.match(
    out.lines.join("\n"),
    /DRY-RUN REFUSED care\/safety: 17_b\.up\.sql \(number 17, sha256/,
  );
});

// ---- ledgerView: the partition of versions ---------------------------------------------------------------------------

test("ledgerView: boundary, roll and unrecorded ranges, a record that could not read, and a rebuilt database", () => {
  const f = (n) => ({ file: `${n}_m.up.sql`, sha256: "a".repeat(64) });
  const trees = new Map([
    ["t16", [1, 2, 16].map(f)],
    ["t18", [1, 2, 16, 17, 18].map(f)],
    ["t19", [1, 2, 16, 17, 18, 19].map(f)],
  ]);
  const record = (id, tree, applied, state = "read") => ({
    id,
    sha: String(id).repeat(40).slice(0, 40),
    at: "t",
    databases: new Map([["safety", { tree, applied, dirty: false, state, files: 0 }]]),
  });
  const v = ledgerView({
    records: [
      record(1, "t16", 16),
      record(2, "t18", 18),
      record(3, "t18", 20),
      record(4, "t19", null, "unreadable"),
      record(5, "t19", 22),
    ],
    trees,
    name: "safety",
  });
  assert.equal(v.boundary, 16);
  assert.equal(v.last, 22);
  assert.deepEqual(
    v.intervals.map((i) => [i.from, i.to, i.kind, i.record.id]),
    [
      [16, 18, "roll", 2],
      [18, 20, "unrecorded", 3],
      [20, 22, "unrecorded", 5],
    ],
  );
  const rebuilt = ledgerView({
    records: [record(1, "t18", 18), record(2, "t16", 3)],
    trees,
    name: "safety",
  });
  assert.equal(rebuilt.boundary, 3);
  assert.deepEqual(
    [...rebuilt.entries.keys()].sort((a, b) => a - b),
    [1, 2, 16],
  );
  assert.match(rebuilt.notes[0], /starts again there/);
});

// ---- the retire list (ACA-2851 r4): a retired record is ignored, said so, and never makes an unapplied file pass ------

const retiredEntry = (id, over = {}) => ({
  id,
  retire: 1,
  reason: "forged file list, see ACA-2851",
  proposer: "ana",
  approver: "ben",
  at: "2026-11-30T12:00:00Z",
  ...over,
});
/** The ledger answer with records `recs` and the retired entries `retired` (the retired records left out, as served). */
const ledgerWithRetired = (recs, retired) => ({ ...ledgerOf(recs), retired });

test("r4: retiring a forged record removes its mismatch refusal and prints that it is ignored; 17 stays refused", async () => {
  const { r, c1, c2, applied } = skippedSeventeen();
  const ledger = ledgerWithRetired(
    [rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 })],
    [retiredEntry(2)],
  );
  const out = await guard(r, { release: c2, deployed: c1, applied, ledger });
  assert.equal(out.code, 1, out.text);
  assert.doesNotMatch(out.text, /does not match git at that commit/);
  assert.match(
    out.text,
    /ledger: record #2 RETIRED \(retire #1, 2026-11-30T12:00:00Z, proposed by ana, approved by ben: forged file list, see ACA-2851\); ignored/,
  );
  // The file that never ran is still refused: git history (round 2) decides it now.
  assert.match(
    out.text,
    /REFUSED care\/safety: 17_z\.up\.sql \(number 17\) is not in the applied set of safety/,
  );
});

test("r4: retiring the record that proved 17 and 18 ran takes the proof away: the guard is stricter, never laxer", async () => {
  const r = repo();
  r.safety("19_x.up.sql", "-- 19\n");
  r.commit("19 merged first, never rolled");
  r.safety("17_y.up.sql", "-- 17\n");
  r.safety("18_z.up.sql", "-- 18\n");
  const c2 = r.commit("17 and 18 merged after, rolled together with 19");
  r.safety("20_next.up.sql", "-- 20\n");
  const c3 = r.commit("next release");
  const applied = { safety: 19, marketing: 50 };
  const one = rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 });
  const two = rec(r.reader, 2, c2, { safety: 19, marketing: 50 });
  const proved = await guard(r, {
    release: c3,
    deployed: c2,
    applied,
    ledger: ledgerOf([one, two]),
  });
  assert.equal(proved.code, 0, proved.text);
  for (const ledger of [
    ledgerWithRetired([one], [retiredEntry(2)]),
    ledgerWithRetired([two], [retiredEntry(1)]),
  ]) {
    const out = await guard(r, { release: c3, deployed: c2, applied, ledger });
    assert.equal(out.code, 1, out.text);
    assert.match(out.text, /17_y\.up\.sql \(number 17\) is not in the applied set of safety/);
    assert.match(out.text, /18_z\.up\.sql \(number 18\) is not in the applied set of safety/);
  }
  const allRetired = await guard(r, {
    release: c3,
    deployed: c2,
    applied,
    ledger: ledgerWithRetired([], [retiredEntry(1), retiredEntry(2, { retire: 2 })]),
  });
  assert.equal(allRetired.code, 1, allRetired.text);
  assert.match(
    allRetired.text,
    /no record left that is not retired \(2 retired\); every database is judged from git history/,
  );
});

test("r4: a record the deployed build cannot read is a problem naming its id and digest (advisory warns, blocking refuses)", async () => {
  for (const mode of ["blocking", "advisory"]) {
    const r = repo({ mode });
    r.safety("17_ok.up.sql");
    const c1 = r.commit("c1");
    const ledger = {
      ...ledgerOf([rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 })]),
      unreadable: [{ id: 2, digest: "d".repeat(64) }],
    };
    const out = await guard(r, {
      release: c1,
      deployed: r.c0,
      applied: { safety: 16, marketing: 50 },
      ledger,
    });
    assert.equal(out.code, mode === "blocking" ? 1 : 0, out.text);
    assert.match(
      out.text,
      new RegExp(
        `the deployed build cannot read ledger record #2 \\(digest ${"d".repeat(64)}\\): the ledger is incomplete`,
      ),
    );
    assert.equal(out.text.includes(FAKE_TOKEN), false);
  }
});

test("r4: the answer with retired / unreadable entries is read strictly; r3's shape still reads", () => {
  const r = repo();
  const one = rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 });
  const good = ledgerOf([one]);
  assert.deepEqual(parseLedgerPage(good, ENV).retired, []);
  const page = parseLedgerPage(
    { ...good, retired: [retiredEntry(2)], unreadable: [{ id: 3, digest: null }], next: 3 },
    ENV,
  );
  assert.deepEqual(
    [page.retired.map((x) => x.id), page.unreadable.map((x) => x.id), page.next],
    [[2], [3], 3],
  );
  for (const [bad, why] of [
    [{ ...good, retired: [retiredEntry(1)] }, /listed twice/],
    [{ ...good, retired: [retiredEntry(2, { approver: "ana" })] }, /two people/],
    [{ ...good, retired: [retiredEntry(2, { extra: 1 })] }, /not exactly/],
    [{ ...good, retired: [retiredEntry(2, { reason: "short" })] }, /reason/],
    [{ ...good, retired: [retiredEntry(3), retiredEntry(2)] }, /not ascending/],
    [{ ...good, unreadable: [{ id: 2, digest: "x" }] }, /digest malformed/],
    [{ ...good, retired: {} }, /not lists/],
    [{ ...good, retired: [retiredEntry(2)], next: 1 }, /next is not its last row/],
    [{ ...good, other: [] }, /not exactly/],
  ])
    assert.throws(() => parseLedgerPage(bad, ENV), why);
});

test("r4: paging carries retired and unreadable entries across pages; next may be a retired row", async () => {
  const r = repo();
  const one = rec(r.reader, 1, r.c0, { safety: 16, marketing: 50 });
  const three = rec(r.reader, 3, r.c0, { safety: 16, marketing: 50 });
  const fetch = async (url) => {
    const body = url.endsWith("after=0&limit=500")
      ? { ...ledgerOf([one]), retired: [retiredEntry(2)], next: 2 }
      : { ...ledgerOf([three]), unreadable: [{ id: 4, digest: "d".repeat(64) }] };
    return { ok: true, status: 200, json: async () => body };
  };
  const got = await fetchLedger(BASE, ENV, FAKE_TOKEN, fetch);
  assert.deepEqual(
    [got.records.map((x) => x.id), got.retired.map((x) => x.id), got.unreadable.map((x) => x.id)],
    [[1, 3], [2], [4]],
  );
});
