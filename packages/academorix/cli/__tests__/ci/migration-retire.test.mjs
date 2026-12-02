// The roll ledger's retire list on the guard side (ACA-2851 r4, CTO Idris 29 Nov 2026, FIG-88), with fakes only: no
// real environment, token, key or database.
//
// Threat model under test (the brief's):
//   - a retire can never make an UNAPPLIED file pass. A retired record takes proofs away and never adds one
//     (migration-order-lib.mjs ledgerView): nothing it says is used, and every range recorded before it keeps its
//     refusals but proves no file ran any more. So every file the guard counts as applied after a retire is one git
//     history alone (round 2, ledger-free) counts as applied, or one a remaining record that git confirms had already
//     proved before the retire; and every refusal of a range recorded before the first retire stays. Proved below over
//     generated ledgers, for every subset of retired records: the ledger's own proofs only shrink (stricter or equal),
//     nothing passes without one, and no earlier refusal is lost;
//   - the helper (migration-retire.mjs) writes the exact text the server checks (one vector, pinned on both sides),
//     refuses self-approval and one signature used twice, sends the token only in its header, never prints it.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ledgerJudge,
  ledgerTimeline,
  ledgerView,
} from "../../src/core/scripts/check/migration-order-lib.mjs";
import {
  checkFields,
  main,
  parseRetireText,
  RETIRE_PATH,
  retireBody,
  retireText,
} from "../../src/core/scripts/check/migration-retire.mjs";
import { createHash } from "node:crypto";

const FAKE_TOKEN = "fake-deploy-guard-token-for-tests-0123456789";
const ENV = "staging-gcp";

// ---- the proof: a retire only removes evidence ------------------------------------------------------------------------

/** A small deterministic generator (mulberry32), so every run checks the same ledgers. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const numberOf = (file) => Number(/^(\d+)_/.exec(file)?.[1] ?? Number.NaN);
const SHAS = ["a", "b", "c"].map((c) => c.repeat(64));

/** One generated case: a database's records, the trees and git confirmations, the release, git's inference. */
function scenario(seed) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const fileOf = (n) => ({ file: `${n}_${pick(["f", "f", "f", "g"])}.up.sql`, sha256: pick(SHAS) });
  const filesUpTo = (top) => {
    const out = [];
    for (let n = 1; n <= top; n++) if (r() < 0.85) out.push(fileOf(n));
    return out;
  };
  const trees = new Map();
  const confirmations = new Map();
  const records = [];
  let applied = 2 + Math.floor(r() * 3);
  const count = 2 + Math.floor(r() * 5);
  for (let id = 1; id <= count; id++) {
    const move = r();
    if (move < 0.15) applied = Math.max(0, applied - 1 - Math.floor(r() * 4));
    else if (move < 0.75) applied += Math.floor(r() * 4);
    const state = r() < 0.12 ? "unreadable" : "read";
    const files = filesUpTo(applied + Math.floor(r() * 3) - 1);
    const tree = `t${seed}-${id}`;
    trees.set(tree, files);
    records.push({
      id,
      sha: String(id).repeat(40).slice(0, 40),
      at: `2026-11-30T10:0${id}:00Z`,
      databases: new Map([
        [
          "db",
          {
            tree,
            files: files.length,
            applied: state === "read" ? applied : null,
            dirty: false,
            state,
          },
        ],
      ]),
    });
    const c = r();
    confirmations.set(
      id,
      c < 0.45
        ? { status: "match", files }
        : c < 0.7
          ? { status: "mismatch", files: filesUpTo(applied + 1) }
          : { status: "unknown", files: null },
    );
  }
  const top = Math.max(1, applied + Math.floor(r() * 3) - 1);
  const entries = [];
  for (let n = 1; n <= top + 2; n++)
    entries.push({
      file: `${n}_${pick(["f", "f", "g"])}.up.sql`,
      number: n,
      direction: "up",
      blob: `b${n}`,
    });
  const hashes = new Map(entries.map((e) => [e, pick(SHAS)]));
  const inferredApplied = entries.filter((e) => e.number <= top && r() < 0.6);
  const inferred = {
    applied: inferredApplied,
    unapplied: entries
      .filter((e) => e.number <= top && !inferredApplied.includes(e))
      .map((entry) => ({ entry, why: "git history" })),
  };
  return {
    records,
    trees,
    confirm: (record) => confirmations.get(record.id) ?? { status: "unknown", files: null },
    entries,
    hashOf: (e) => hashes.get(e) ?? null,
    inferred,
    top,
  };
}

function judge(s, timeline) {
  const view = ledgerView({ records: timeline, trees: s.trees, name: "db", confirm: s.confirm });
  return {
    view,
    set: ledgerJudge({
      db: "db",
      entries: s.entries,
      highest: s.top,
      inferred: s.inferred,
      view,
      hashOf: s.hashOf,
    }),
  };
}

/** Whether a roll range of `view`, owned by a kept record and confirmed by git, ran exactly this file's number. */
function rollProves(view, e, kept) {
  if (view.boundary === null || e.number <= view.boundary) return false;
  return view.intervals.some(
    (iv) =>
      iv.kind === "roll" &&
      iv.confirmed &&
      kept(iv.record) &&
      e.number > iv.from &&
      e.number <= iv.to &&
      iv.files.some((f) => numberOf(f.file) === e.number),
  );
}

test("a retire never makes an unapplied file pass: every file that passes after it, git alone or a remaining confirmed record already proved", () => {
  let cases = 0;
  let loosened = 0;
  let tightened = 0;
  let keptRefusals = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const s = scenario(seed);
    const base = judge(s, ledgerTimeline({ records: s.records }));
    const n = s.records.length;
    for (let mask = 1; mask < 1 << n; mask++) {
      cases++;
      const gone = new Set(s.records.filter((_, i) => mask & (1 << i)).map((x) => x.id));
      const kept = (record) => !gone.has(record.id);
      const retired = [...gone].map((id) => ({
        id,
        retire: id,
        reason: "generated retire for the proof",
        proposer: "ana",
        approver: "ben",
        at: "t",
      }));
      const after = judge(s, ledgerTimeline({ records: s.records.filter(kept), retired }));
      const inferred = new Set(s.inferred.applied);
      for (const e of after.set.applied)
        assert.ok(
          inferred.has(e) || rollProves(base.view, e, kept),
          `seed ${seed}, retired ${[...gone]}: ${e.file} passes with neither git history nor an earlier, remaining proof`,
        );
      // Stricter or equal: what the LEDGER proves (applied, but not by git alone) only shrinks.
      const provenBefore = new Set(base.set.applied.filter((e) => !inferred.has(e)));
      for (const e of after.set.applied.filter((x) => !inferred.has(x)))
        assert.ok(
          provenBefore.has(e) || rollProves(base.view, e, kept),
          `seed ${seed}, retired ${[...gone]}: the ledger proves ${e.file} only after the retire`,
        );
      // Every roll range that can still prove a file ran is one that existed before the retire, owned by the same kept
      // record, and later than every retired record.
      for (const iv of after.view.intervals.filter((i) => i.kind === "roll" && i.confirmed))
        assert.ok(
          kept(iv.record) &&
            [...gone].every((id) => iv.record.id > id) &&
            base.view.intervals.some(
              (b) =>
                b.kind === "roll" &&
                b.record.id === iv.record.id &&
                b.from === iv.from &&
                b.to === iv.to,
            ),
          `seed ${seed}, retired ${[...gone]}: a roll range appeared that was not there before`,
        );
      // No earlier refusal is lost: a roll range recorded before the first retired record that moved past a number
      // without a file for it (ledger-skip) still refuses that file, and so does a hash conflict with a file a kept
      // record itself lists. (The files git supplies for a record arrive only with a movement it made; a record that
      // moved the database only after a retired one reads as the first again, so those are re-read as git decides. And
      // a rebuilt database, which the records kept show by an applied version that went down, starts the view again:
      // what was recorded before that point is about the old database; when the kept records show it was rebuilt
      // after the last of them, the ledger is not used at all and git decides, as in round 2.)
      const stale = after.set.summary !== null && "ignored" in after.set.summary;
      const firstGone = Math.min(...gone);
      const refusedAfter = new Set(after.set.unapplied.map((u) => u.entry));
      for (const u of base.set.unapplied) {
        const iv = base.view.intervals.find(
          (i) => u.entry.number > i.from && u.entry.number <= i.to,
        );
        const earlierSkip =
          u.rule === "ledger-skip" && iv !== undefined && iv.record.id < firstGone;
        const keptConflict =
          u.rule === "ledger-conflict" &&
          (base.view.entries.get(u.entry.number) ?? []).some(
            (l) =>
              kept(l.record) &&
              (after.view.restarted === null || l.record.id >= after.view.restarted) &&
              (l.file !== u.entry.file || u.sha256 === null || l.sha256 !== u.sha256) &&
              (s.trees.get(l.record.databases.get("db").tree) ?? []).some(
                (f) => f.file === l.file && f.sha256 === l.sha256,
              ),
          );
        if (!stale && (earlierSkip || keptConflict)) {
          keptRefusals++;
          assert.ok(
            refusedAfter.has(u.entry),
            `seed ${seed}, retired ${[...gone]}: ${u.entry.file} (${u.rule}) was refused before the retire and passes after it`,
          );
        }
      }
      const before = new Set(base.set.applied);
      if (after.set.applied.some((e) => !before.has(e))) loosened++;
      if (base.set.applied.some((e) => !after.set.applied.includes(e))) tightened++;
    }
  }
  // Not vacuous: retires both remove refusals that rested on the retired record and take proofs away.
  assert.ok(cases > 3_000, `${cases} cases`);
  assert.ok(loosened > 0 && tightened > 0, `loosened ${loosened}, tightened ${tightened}`);
  assert.ok(keptRefusals > 100, `${keptRefusals} earlier refusals checked`);
});

test("no retire, no change: the timeline of a ledger without retires is its records", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const s = scenario(seed);
    const a = judge(s, s.records);
    const b = judge(s, ledgerTimeline({ records: s.records, retired: [] }));
    assert.deepEqual(
      b.set.applied.map((e) => e.file),
      a.set.applied.map((e) => e.file),
    );
  }
});

test("ledgerView: a retired record reads nothing; earlier ranges keep their refusals and lose their proofs", () => {
  const f = (n) => ({ file: `${n}_m.up.sql`, sha256: SHAS[0] });
  const trees = new Map([
    ["t16", [1, 2, 16].map(f)],
    ["t18", [1, 2, 16, 18].map(f)],
    ["t20", [1, 2, 16, 18, 19, 20].map(f)],
    ["t22", [1, 2, 16, 18, 19, 20, 21, 22].map(f)],
  ]);
  const record = (id, tree, applied) => ({
    id,
    sha: String(id).repeat(40).slice(0, 40),
    at: "t",
    databases: new Map([["db", { tree, applied, dirty: false, state: "read", files: 0 }]]),
  });
  const retire = (id) => ({
    id,
    retire: id,
    reason: "a bad record here",
    proposer: "ana",
    approver: "ben",
    at: "t",
  });
  const confirm = () => ({ status: "match", files: null });
  const records = [record(1, "t16", 16), record(2, "t18", 18), record(4, "t22", 22)];
  const v = ledgerView({
    records: ledgerTimeline({ records, retired: [retire(3)] }),
    trees,
    name: "db",
    confirm,
  });
  assert.equal(v.boundary, 16, "the boundary stays the first record's");
  assert.deepEqual(
    v.intervals.map((i) => [i.from, i.to, i.record.id, i.kind, i.confirmed]),
    [
      [16, 18, 2, "roll", false],
      [18, 22, 4, "unrecorded", true],
    ],
  );
  // Judged with git saying "applied" for everything: record 2 moved 16 -> 18 without a 17, so 17 stays refused after the
  // retire of record 3; 18 is no longer proved by record 2 (git decides it); 19-22 went through a range the retired record
  // owned, so git decides them too.
  const entries = [16, 17, 18, 19, 20, 21, 22].map((n) => ({
    file: `${n}_m.up.sql`,
    number: n,
    direction: "up",
  }));
  const judgeWith = (timeline, inferredApplied) =>
    ledgerJudge({
      db: "db",
      entries,
      highest: 22,
      inferred: {
        applied: entries.filter((e) => inferredApplied.includes(e.number)),
        unapplied: entries
          .filter((e) => !inferredApplied.includes(e.number))
          .map((entry) => ({ entry, why: "git history" })),
      },
      view: ledgerView({ records: timeline, trees, name: "db", confirm }),
      hashOf: () => SHAS[0],
    });
  const all = [16, 17, 18, 19, 20, 21, 22];
  const lastRetired = judgeWith(
    ledgerTimeline({ records: records.slice(0, 2), retired: [retire(3)] }),
    all,
  );
  assert.deepEqual(
    lastRetired.unapplied.map((u) => [u.entry.number, u.rule]),
    [[17, "ledger-skip"]],
    "retiring the LAST record keeps the earlier record's refusal of 17",
  );
  const none = judgeWith(
    ledgerTimeline({ records: records.slice(0, 2), retired: [retire(3)] }),
    [16],
  );
  assert.deepEqual(
    none.applied.map((e) => e.number),
    [16],
    "with git saying nothing ran, no earlier range proves 18 any more",
  );
  const unretired = judgeWith(records.slice(0, 2), [16]);
  assert.deepEqual(
    unretired.applied.map((e) => e.number),
    [16, 18],
    "before the retire, record 2 (git-confirmed) proved 18",
  );
});

// ---- the helper -------------------------------------------------------------------------------------------------------

const VECTOR = {
  env: ENV,
  record: 17,
  recordDigest: "e".repeat(64),
  reason: "forged file list for staging test vector",
  proposer: "vector-proposer",
  approver: "vector-approver",
  issued: "2026-11-29T16:20:00Z",
};
const SIG_P = "-----BEGIN SSH SIGNATURE-----\nAAAAproposer\n-----END SSH SIGNATURE-----\n";
const SIG_A = "-----BEGIN SSH SIGNATURE-----\nAAAAapprover\n-----END SSH SIGNATURE-----\n";

test("the signed text: the server's vector (deploy-retire.test.ts pins the same hash), read back strictly", () => {
  const text = retireText(VECTOR);
  assert.equal(
    createHash("sha256").update(text).digest("hex"),
    "e7815ab2780a79e7b3d0071d3ae72150d06eb5b974d2739aead9f8cc985f692b",
  );
  assert.deepEqual(parseRetireText(text), VECTOR);
  assert.throws(
    () => parseRetireText(text.replace("record: 17", "record: 017")),
    /exact form|record/,
  );
  assert.throws(() => parseRetireText(`${text}extra: 1\n`), /not a retire/);
  assert.throws(() => parseRetireText(text.trimEnd()), /not a retire/);
});

test("self-approval, a bad reason or one signature used twice are refused before anything is sent", () => {
  assert.throws(() => checkFields({ ...VECTOR, approver: VECTOR.proposer }), /self-approval/);
  assert.throws(() => checkFields({ ...VECTOR, reason: "short" }), /reason/);
  assert.throws(() => checkFields({ ...VECTOR, reason: "two\nlines here please" }), /reason/);
  assert.throws(() => retireBody(VECTOR, SIG_P, SIG_P), /same/);
  assert.throws(() => retireBody(VECTOR, "not a signature", SIG_A), /armored/);
  assert.deepEqual(Object.keys(retireBody(VECTOR, SIG_P, SIG_A)).sort(), [
    "approver",
    "env",
    "issued",
    "proposer",
    "reason",
    "record",
    "recordDigest",
  ]);
});

test("text: prints exactly the signed text; issued defaults to now, to the second", async () => {
  const out = await main(
    [
      "text",
      "--env",
      ENV,
      "--record",
      "17",
      "--record-digest",
      "e".repeat(64),
      "--reason",
      VECTOR.reason,
      "--proposer",
      VECTOR.proposer,
      "--approver",
      VECTOR.approver,
    ],
    { env: {}, now: () => Date.parse("2026-11-29T16:20:00.456Z") },
  );
  assert.equal(out.code, 0, out.lines.join("\n"));
  assert.equal(`${out.lines.join("\n")}\n`, retireText(VECTOR));
  const self = await main(
    [
      "text",
      "--env",
      ENV,
      "--record",
      "17",
      "--record-digest",
      "e".repeat(64),
      "--reason",
      VECTOR.reason,
      "--proposer",
      "ana",
      "--approver",
      "ana",
    ],
    { env: {} },
  );
  assert.equal(self.code, 2);
});

test("submit: one POST with the token only in its header, redirects refused; the answer is reported, the token never", async () => {
  const files = { "t.txt": retireText(VECTOR), "p.sig": SIG_P, "a.sig": SIG_A };
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ retired: true, id: 3, record: 17 }) };
  };
  const out = await main(
    [
      "submit",
      "--env",
      ENV,
      "--text",
      "t.txt",
      "--proposer-signature",
      "p.sig",
      "--approver-signature",
      "a.sig",
    ],
    { env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN }, fetch, readFile: (p) => files[p] },
  );
  assert.equal(out.code, 0, out.lines.join("\n"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://${ENV}-academorix-xt52.encr.app${RETIRE_PATH}`);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.headers["X-Deploy-Guard-Token"], FAKE_TOKEN);
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.proposer.name, "vector-proposer");
  assert.equal(JSON.stringify(sent).includes(FAKE_TOKEN), false);
  assert.match(out.lines.join("\n"), /RETIRED record #17 of staging-gcp \(retire #3/);
  assert.equal(out.lines.join("\n").includes(FAKE_TOKEN), false);

  const refused = await main(
    [
      "submit",
      "--env",
      ENV,
      "--text",
      "t.txt",
      "--proposer-signature",
      "p.sig",
      "--approver-signature",
      "a.sig",
    ],
    {
      env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN },
      fetch: async () => ({
        ok: false,
        status: 403,
        json: async () => ({ code: "permission_denied", message: `bad ${FAKE_TOKEN}` }),
      }),
      readFile: (p) => files[p],
    },
  );
  assert.equal(refused.code, 1);
  assert.match(refused.lines.join("\n"), /REFUSED \(HTTP 403\)/);
  assert.equal(refused.lines.join("\n").includes(FAKE_TOKEN), false);

  const otherEnv = await main(
    [
      "submit",
      "--env",
      "production-gcp",
      "--text",
      "t.txt",
      "--proposer-signature",
      "p.sig",
      "--approver-signature",
      "a.sig",
    ],
    {
      env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN },
      fetch: async () => assert.fail("nothing may be sent"),
      readFile: (p) => files[p],
    },
  );
  assert.equal(otherEnv.code, 2);
  const noToken = await main(["show", "--env", ENV, "--record", "17"], {
    env: {},
    fetch: async () => assert.fail("no"),
  });
  assert.equal(noToken.code, 1);
});

test("show: names the record's digest, or says it is unreadable or already retired", async () => {
  const page = {
    env: ENV,
    records: [],
    trees: {},
    next: null,
    retired: [
      { id: 5, retire: 2, reason: "a bad record here", proposer: "ana", approver: "ben", at: "t" },
    ],
    unreadable: [{ id: 17, digest: "d".repeat(64) }],
  };
  const fetch = async () => ({ ok: true, status: 200, json: async () => page });
  const deps = { env: { DEPLOY_GUARD_TOKEN: FAKE_TOKEN }, fetch };
  const u = await main(["show", "--env", ENV, "--record", "17"], deps);
  assert.equal(u.code, 0);
  assert.match(
    u.lines.join("\n"),
    new RegExp(
      `record #17 of staging-gcp: UNREADABLE by the deployed build, digest ${"d".repeat(64)}`,
    ),
  );
  const x = await main(["show", "--env", ENV, "--record", "5"], deps);
  assert.match(
    x.lines.join("\n"),
    /already RETIRED \(retire #2, t, proposed by ana, approved by ben\)/,
  );
  const none = await main(["show", "--env", ENV, "--record", "9"], deps);
  assert.equal(none.code, 1);
});
