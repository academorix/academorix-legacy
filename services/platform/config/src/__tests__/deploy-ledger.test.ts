import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  buildRoll,
  contentDigest,
  LEDGER_MAX_BODY_BYTES,
  LEDGER_PAGE_MAX,
  LEDGER_READ_EVENT,
  LEDGER_RECORD_EVENT,
  parseStoredDatabases,
  parseStoredFiles,
  parseSubmission,
  readLimitedBody,
  recordFromRow,
  serveReadRolls,
  serveRecordRoll,
  treeDigest,
  type LedgerAuditLine,
  type LedgerFile,
  type NewRoll,
  type ReadDeps,
  type RecordDeps,
  type RollRecord,
} from "../modules/deploy/functions/deploy-ledger";
import type { DatabaseMigrations } from "../modules/deploy/functions/deploy-migrations";

/*
 * The roll ledger (ACA-2851 r3), the pure rules, with fakes only (no Encore, no database, no real token). Threat model
 * under test: only the token opens either route and any bad token answers the identical 404 before the body, a
 * database or the ledger is read or written; the ledger is append-only (no route changes or removes a record); a
 * record is bound to the build that serves it (this environment, this revision, one record per Encore deploy), so a
 * failed roll or a replayed POST writes nothing; the applied versions in a record are read by the server, never taken
 * from the caller; no token is in an answer or an audit line.
 */

const TOKEN = "fake-deploy-guard-token-for-tests-0123456789";
const OTHER = "fake-deploy-guard-token-for-tests-9876543210";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const OLD_SHA = "fedcba9876543210fedcba9876543210fedcba98";
const H = (c: string) => c.repeat(64);

const here = fileURLToPath(new URL(".", import.meta.url));
const services = fileURLToPath(new URL("../../../..", import.meta.url));

function submission(over: Record<string, unknown> = {}) {
  return {
    env: "staging-gcp",
    sha: SHA,
    writer: "ci",
    databases: [
      {
        name: "safety",
        files: [
          { file: "1_init.up.sql", sha256: H("a") },
          { file: "17_paper.up.sql", sha256: H("b") },
        ],
      },
      { name: "marketing", files: [{ file: "50_m.up.sql", sha256: H("c") }] },
    ],
    ...over,
  };
}

const STAMPED: DatabaseMigrations[] = [
  { name: "safety", state: "read", versions: [17], highest: 17, dirty: false },
  { name: "marketing", state: "unreadable", versions: [], highest: null, dirty: false },
];

/** A fake store that keeps one record per deploy id, as the table's unique constraint does. */
function fakeStore() {
  const rows: NewRoll[] = [];
  const append = async (roll: NewRoll) => {
    const i = rows.findIndex((r) => r.deployId === roll.deployId);
    const existing = rows[i];
    if (existing) return { inserted: false, id: i + 1, digest: existing.digest };
    rows.push(roll);
    return { inserted: true, id: rows.length, digest: roll.digest };
  };
  return { rows, append };
}

function recordDeps(over: Partial<RecordDeps> = {}) {
  const audits: LedgerAuditLine[] = [];
  const calls = { admit: 0, body: 0, stamp: 0, append: 0 };
  const store = fakeStore();
  const d: RecordDeps = {
    header: TOKEN,
    configured: TOKEN,
    admit: async () => {
      calls.admit++;
      return true;
    },
    readBody: async () => {
      calls.body++;
      return { ok: true, text: JSON.stringify(submission()) };
    },
    running: { env: "staging-gcp", revision: SHA, deployId: "deploy-1" },
    knownDatabases: ["marketing", "safety"],
    stamp: async () => {
      calls.stamp++;
      return STAMPED;
    },
    append: async (roll) => {
      calls.append++;
      return store.append(roll);
    },
    audit: (l) => audits.push(l),
    ...over,
  };
  return { d, audits, calls, store };
}

describe("digests (the guard computes the same: packages/academorix/cli/__tests__/ci/migration-ledger.test.mjs pins the same vector)", () => {
  it("tree digest: sorted by file name (code points), [[file, sha256]] as compact JSON, SHA-256", () => {
    const tree = treeDigest([
      { file: "2_b.up.sql", sha256: H("b") },
      { file: "10_a.up.sql", sha256: H("a") },
    ]);
    expect(tree).toBe("7a34906cec6001e0ecc176d8f93b38a5a272b27b5c589828dff71955e8c5b331");
    expect(treeDigest([])).toBe("4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945");
    expect(
      contentDigest("staging-gcp", SHA, "ci", [
        { name: "safety", tree },
        { name: "marketing", tree: H("c") },
      ]),
    ).toBe("5e9f138835540452c05630d82aab8a0c6037feae4a424fe32063bc22d34b079e");
  });
});

describe("the body", () => {
  it("accepts exactly { env, sha, writer, databases } with every database of this build once", () => {
    const p = parseSubmission(submission(), ["marketing", "safety"]);
    expect(p.ok).toBe(true);
  });

  it("refuses anything else, including an applied version or any extra field from the caller", () => {
    const known = ["marketing", "safety"];
    const bad: unknown[] = [
      null,
      [],
      "x",
      submission({ extra: 1 }),
      submission({ applied: { safety: 99 } }),
      submission({ env: "Staging GCP" }),
      submission({ sha: "abc" }),
      submission({ sha: SHA.toUpperCase() }),
      submission({ writer: "someone" }),
      submission({ databases: [] }),
      submission({ databases: [{ name: "safety", files: [] }] }),
      submission({
        databases: [
          { name: "safety", files: [], applied: 99 },
          { name: "marketing", files: [] },
        ],
      }),
      submission({
        databases: [
          { name: "safety", files: [] },
          { name: "safety", files: [] },
        ],
      }),
      submission({
        databases: [
          { name: "safety", files: [] },
          { name: "marketing", files: [] },
          { name: "medical", files: [] },
        ],
      }),
      submission({
        databases: [
          { name: "safety", files: [{ file: "1_x.down.sql", sha256: H("a") }] },
          { name: "marketing", files: [] },
        ],
      }),
      submission({
        databases: [
          { name: "safety", files: [{ file: "../1_x.up.sql", sha256: H("a") }] },
          { name: "marketing", files: [] },
        ],
      }),
      submission({
        databases: [
          { name: "safety", files: [{ file: "1_x.up.sql", sha256: H("A") }] },
          { name: "marketing", files: [] },
        ],
      }),
      submission({
        databases: [
          {
            name: "safety",
            files: [
              { file: "1_x.up.sql", sha256: H("a") },
              { file: "1_x.up.sql", sha256: H("a") },
            ],
          },
          { name: "marketing", files: [] },
        ],
      }),
      submission({
        databases: [
          { name: "safety", files: [{ file: "1_x.up.sql", sha256: H("a"), applied: true }] },
          { name: "marketing", files: [] },
        ],
      }),
    ];
    for (const b of bad) expect(parseSubmission(b, known).ok, JSON.stringify(b)).toBe(false);
  });

  it("a body is read up to the limit and no further", async () => {
    let pulled = 0;
    async function* chunks() {
      for (let i = 0; i < 100; i++) {
        pulled++;
        yield Buffer.alloc(400_000);
      }
    }
    expect(await readLimitedBody(chunks(), LEDGER_MAX_BODY_BYTES)).toEqual({
      ok: false,
      reason: "too_large",
    });
    expect(pulled).toBe(3);
    async function* small() {
      yield Buffer.from('{"a":', "utf8");
      yield "1}";
    }
    expect(await readLimitedBody(small(), 100)).toEqual({ ok: true, text: '{"a":1}' });
  });
});

describe("POST: the token, before anything is read or written", () => {
  it("unset or short secret, missing, empty, repeated or wrong token: the identical 404; body, databases and ledger untouched", async () => {
    const cases: [Partial<RecordDeps>, string][] = [
      [{ configured: undefined }, "unset"],
      [{ configured: "short-placeholder" }, "unset"],
      [{ header: undefined }, "missing"],
      [{ header: "" }, "missing"],
      [{ header: [TOKEN, TOKEN] }, "missing"],
      [{ header: OTHER }, "mismatch"],
      [{ header: TOKEN.toUpperCase() }, "mismatch"],
      [{ header: `${TOKEN} ` }, "mismatch"],
    ];
    const bodies = new Set<string>();
    for (const [over, reason] of cases) {
      const { d, calls, audits, store } = recordDeps(over);
      const answer = await serveRecordRoll(d);
      expect(answer.status).toBe(404);
      bodies.add(JSON.stringify(answer.body));
      expect(calls.body).toBe(0);
      expect(calls.stamp).toBe(0);
      expect(calls.append).toBe(0);
      expect(store.rows).toEqual([]);
      expect(audits.map((a) => [a.outcome, a.reason])).toEqual([["refused", reason]]);
    }
    expect([...bodies]).toEqual([JSON.stringify({ code: "not_found", message: "not found" })]);
  });

  it("over the per-address limit: 429 before the token is compared; nothing read", async () => {
    const { d, calls } = recordDeps({ admit: async () => false });
    const answer = await serveRecordRoll(d);
    expect(answer.status).toBe(429);
    expect(calls.body + calls.stamp + calls.append).toBe(0);
  });
});

describe("POST: bound to the build that serves it", () => {
  it("a failed roll (the old build still serves) writes nothing: 409, no database read, nothing appended", async () => {
    const { d, calls, store, audits } = recordDeps({
      running: { env: "staging-gcp", revision: OLD_SHA, deployId: "deploy-0" },
    });
    const answer = await serveRecordRoll(d);
    expect(answer.status).toBe(409);
    expect(calls.stamp).toBe(0);
    expect(store.rows).toEqual([]);
    expect(audits.map((a) => a.reason)).toEqual(["not_serving"]);
  });

  it("another environment, an unknown revision or no deploy id: 409, nothing written", async () => {
    for (const running of [
      { env: "production-gcp", revision: SHA, deployId: "deploy-1" },
      { env: "staging-gcp", revision: "", deployId: "deploy-1" },
      { env: "staging-gcp", revision: SHA, deployId: "" },
    ]) {
      const { d, store, calls } = recordDeps({ running });
      expect((await serveRecordRoll(d)).status).toBe(409);
      expect(store.rows).toEqual([]);
      expect(calls.stamp).toBe(0);
    }
  });

  it("a malformed, oversized or foreign body: 400 / 413, nothing written", async () => {
    const cases: [string, number][] = [
      ["{", 400],
      [JSON.stringify(submission({ writer: "x" })), 400],
      [JSON.stringify(submission({ applied: 3 })), 400],
    ];
    for (const [text, status] of cases) {
      const { d, store } = recordDeps({ readBody: async () => ({ ok: true, text }) });
      expect((await serveRecordRoll(d)).status).toBe(status);
      expect(store.rows).toEqual([]);
    }
    const big = recordDeps({ readBody: async () => ({ ok: false, reason: "too_large" }) });
    expect((await serveRecordRoll(big.d)).status).toBe(413);
    expect(big.store.rows).toEqual([]);
  });

  it("recorded: env, sha and deploy id from the runtime; applied versions read by the server; one audit line", async () => {
    const { d, store, audits } = recordDeps();
    const answer = await serveRecordRoll(d);
    expect(answer.status).toBe(200);
    expect(store.rows).toHaveLength(1);
    const row = store.rows[0];
    expect(row?.env).toBe("staging-gcp");
    expect(row?.sha).toBe(SHA);
    expect(row?.deployId).toBe("deploy-1");
    expect(row?.databases).toEqual([
      {
        name: "marketing",
        tree: treeDigest([{ file: "50_m.up.sql", sha256: H("c") }]),
        files: 1,
        applied: null,
        dirty: false,
        state: "unreadable",
      },
      {
        name: "safety",
        tree: treeDigest([
          { file: "1_init.up.sql", sha256: H("a") },
          { file: "17_paper.up.sql", sha256: H("b") },
        ]),
        files: 2,
        applied: 17,
        dirty: false,
        state: "read",
      },
    ]);
    expect(row?.trees.size).toBe(2);
    expect(answer.body).toEqual({ recorded: true, id: 1, digest: row?.digest });
    expect(row?.digest).toBe(
      contentDigest(
        "staging-gcp",
        SHA,
        "ci",
        (row?.databases ?? []).map((x) => ({ name: x.name, tree: x.tree })),
      ),
    );
    expect(audits).toEqual([
      {
        audit: LEDGER_RECORD_EVENT,
        outcome: "recorded",
        reason: null,
        id: 1,
        records: 1,
        revision: SHA,
      },
    ]);
  });

  it("one record per deploy: a replayed POST appends nothing and answers the existing record", async () => {
    const { d, store, audits } = recordDeps();
    const first = await serveRecordRoll(d);
    const replay = await serveRecordRoll(d);
    expect(store.rows).toHaveLength(1);
    expect(replay).toEqual({
      status: 200,
      body: { recorded: false, id: 1, digest: first.status === 200 ? first.body.digest : "" },
    });
    expect(audits.map((a) => a.outcome)).toEqual(["recorded", "duplicate"]);
    // Other content for the same deploy (a token holder racing the deploy path): still one record, and the
    // answer's digest is the stored one, so the writer sees it is not its own.
    const forged = await serveRecordRoll({
      ...d,
      readBody: async () => ({
        ok: true,
        text: JSON.stringify(
          submission({
            databases: [
              { name: "safety", files: [{ file: "17_other.up.sql", sha256: H("d") }] },
              { name: "marketing", files: [] },
            ],
          }),
        ),
      }),
    });
    expect(store.rows).toHaveLength(1);
    expect(forged.status === 200 && forged.body.recorded).toBe(false);
    expect(forged.status === 200 ? forged.body.digest : "").toBe(store.rows[0]?.digest);
  });

  it("the audit line never holds the presented value or the secret", async () => {
    for (const over of [{}, { header: OTHER }, { header: undefined }, { configured: "short" }]) {
      const r = recordDeps(over);
      await serveRecordRoll(r.d);
      expect(r.audits).toHaveLength(1);
      const text = JSON.stringify(r.audits);
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(OTHER);
      expect(Object.keys(r.audits[0] ?? {}).sort()).toEqual([
        "audit",
        "id",
        "outcome",
        "reason",
        "records",
        "revision",
      ]);
    }
  });
});

describe("GET: one page of this environment's records", () => {
  const record = (id: number, env = "staging-gcp"): RollRecord => ({
    id,
    env,
    sha: SHA,
    deployId: `deploy-${id}`,
    writer: "ci",
    at: "2026-11-30T10:00:00Z",
    digest: H("e"),
    databases: [
      { name: "safety", tree: H("1"), files: 1, applied: 17, dirty: false, state: "read" },
    ],
  });

  function readDeps(over: Partial<ReadDeps> = {}) {
    const audits: LedgerAuditLine[] = [];
    let pages = 0;
    const trees = new Map<string, LedgerFile[]>([
      [H("1"), [{ file: "17_paper.up.sql", sha256: H("b") }]],
      [H("2"), [{ file: "18_unused.up.sql", sha256: H("c") }]],
    ]);
    const d: ReadDeps = {
      header: TOKEN,
      configured: TOKEN,
      admit: async () => true,
      after: null,
      limit: null,
      running: { env: "staging-gcp", revision: SHA, deployId: "deploy-9" },
      page: async () => {
        pages++;
        return {
          records: [record(1), record(2), record(3, "production-gcp")],
          trees,
          retired: [],
          unreadable: [],
          more: true,
          lastId: 3,
        };
      },
      audit: (l) => audits.push(l),
      ...over,
    };
    return { d, audits, pages: () => pages };
  }

  it("any bad token: the identical 404 before the ledger is read", async () => {
    for (const over of [
      { configured: undefined },
      { configured: "short" },
      { header: undefined },
      { header: [TOKEN, TOKEN] },
      { header: OTHER },
    ]) {
      const r = readDeps(over);
      const answer = await serveReadRolls(r.d);
      expect(answer).toEqual({ status: 404, body: { code: "not_found", message: "not found" } });
      expect(r.pages()).toBe(0);
      expect(r.audits.map((a) => a.outcome)).toEqual(["refused"]);
    }
  });

  it("served: this environment's records only, the trees they name, next = the page's last row while more follow", async () => {
    const r = readDeps({ after: "0", limit: "2" });
    const answer = await serveReadRolls(r.d);
    expect(answer.status).toBe(200);
    if (answer.status !== 200) return;
    expect(answer.body.env).toBe("staging-gcp");
    expect(answer.body.records.map((x) => x.id)).toEqual([1, 2]);
    expect(answer.body.trees).toEqual({ [H("1")]: [["17_paper.up.sql", H("b")]] });
    // The page's last ROW (r4: it may be a retired or unreadable one, or another environment's), so nothing is re-read.
    expect(answer.body.next).toBe(3);
    // No retired or unreadable row on this page: the answer has r3's exact shape.
    expect(Object.keys(answer.body).sort()).toEqual(["env", "next", "records", "trees"]);
    expect(r.audits).toEqual([
      {
        audit: LEDGER_READ_EVENT,
        outcome: "served",
        reason: null,
        id: null,
        records: 2,
        revision: SHA,
      },
    ]);
    expect(JSON.stringify(answer.body)).not.toContain(TOKEN);
  });

  it("r4: retired and unreadable rows are served as such (keys present only when the page has any), never as records", async () => {
    const r = readDeps({
      page: async () => ({
        records: [record(1)],
        trees: new Map([[H("1"), [{ file: "17_paper.up.sql", sha256: H("b") }]]]),
        retired: [
          {
            id: 2,
            retire: 1,
            reason: "forged file list on staging",
            proposer: "ana",
            approver: "ben",
            at: "2026-11-30T11:00:00Z",
          },
        ],
        unreadable: [{ id: 3, digest: H("d") }],
        more: false,
        lastId: 3,
      }),
    });
    const answer = await serveReadRolls(r.d);
    expect(answer.status).toBe(200);
    if (answer.status !== 200) return;
    expect(answer.body.records.map((x) => x.id)).toEqual([1]);
    expect(answer.body.retired?.map((x) => [x.id, x.retire, x.proposer, x.approver])).toEqual([
      [2, 1, "ana", "ben"],
    ]);
    expect(answer.body.unreadable).toEqual([{ id: 3, digest: H("d") }]);
    expect(answer.body.next).toBeNull();
    expect(JSON.stringify(answer.body)).not.toContain(TOKEN);
  });

  it("after and limit must be whole numbers in range", async () => {
    for (const [after, limit] of [
      ["-1", null],
      ["x", null],
      [null, "0"],
      [null, String(LEDGER_PAGE_MAX + 1)],
      [null, "1e3"],
    ]) {
      const r = readDeps({ after, limit });
      expect((await serveReadRolls(r.d)).status).toBe(400);
      expect(r.pages()).toBe(0);
    }
  });
});

describe("stored rows are read back strictly", () => {
  it("a row in another shape is refused (never half-read)", () => {
    const good = {
      id: "7",
      env: "staging-gcp",
      sha: SHA,
      deploy_id: "d",
      writer: "box",
      digest: H("a"),
      databases: JSON.stringify([
        { name: "safety", tree: H("b"), files: 2, applied: 17, dirty: false, state: "read" },
      ]),
      at: "2026-11-30T10:00:00Z",
    };
    expect(recordFromRow(good)?.id).toBe(7);
    expect(recordFromRow({ ...good, writer: "x" })).toBeNull();
    expect(recordFromRow({ ...good, id: "x" })).toBeNull();
    expect(recordFromRow({ ...good, databases: "[{}]" })).toBeNull();
    expect(parseStoredDatabases("{")).toBeNull();
    expect(parseStoredFiles(JSON.stringify([{ file: "1_a.up.sql", sha256: H("a") }]))).toEqual([
      { file: "1_a.up.sql", sha256: H("a") },
    ]);
    expect(parseStoredFiles(JSON.stringify([{ file: "1_a.up.sql" }]))).toBeNull();
  });

  it("buildRoll keeps every database's files as a sorted, content-addressed tree", () => {
    const p = parseSubmission(submission(), ["marketing", "safety"]);
    if (!p.ok) throw new Error(p.why);
    const roll = buildRoll(p.value, { env: "staging-gcp", revision: SHA, deployId: "d" }, STAMPED);
    const safety = roll.databases.find((x) => x.name === "safety");
    expect(roll.trees.get(safety?.tree ?? "")).toEqual([
      { file: "17_paper.up.sql", sha256: H("b") },
      { file: "1_init.up.sql", sha256: H("a") },
    ]);
  });
});

// ---- wiring: append-only routes, one token, the SQL only in the store ------------------------------------------------

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === "encore.gen" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith(".ts")) out.push(p);
  }
  return out;
}
const sourceFiles = walk(services).filter((f) => !f.endsWith(".test.ts"));
const rel = (f: string) => relative(services, f).split("\\").join("/");

describe("wiring", () => {
  const guardSrc = readFileSync(join(here, "../modules/deploy/actions/deploy-guard.ts"), "utf8");
  const storeSrc = readFileSync(
    join(here, "../modules/deploy/functions/deploy-ledger-store.ts"),
    "utf8",
  );
  const migration = readFileSync(
    join(here, "..", "database", "migrations", "4_deploy_roll_ledger.up.sql"),
    "utf8",
  );

  it("the ledger has exactly two routes, POST and GET of /internal/deploy/rolls, both token-only and sensitive", () => {
    const decls = [...guardSrc.matchAll(/api\.raw\(\s*\{([^}]*)\}/g)].map((m) => m[1] ?? "");
    const rolls = decls.filter((d) => d.includes('path: "/internal/deploy/rolls"'));
    expect(rolls.map((d) => /method: "(\w+)"/.exec(d)?.[1]).sort()).toEqual(["GET", "POST"]);
    for (const d of rolls) {
      expect(d).toMatch(/expose: true/);
      expect(d).toMatch(/auth: false/);
      expect(d).toMatch(/sensitive: true/);
    }
    // No other file declares a route under /internal/deploy/, and no method that changes or removes a record exists.
    const elsewhere = sourceFiles
      .filter((f) => !f.endsWith("deploy-guard.ts"))
      .filter((f) => /path:\s*["'`]\/internal\/deploy\//.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(elsewhere).toEqual([]);
    expect(guardSrc).not.toMatch(/method: "(PUT|PATCH|DELETE)"/);
    expect(guardSrc).not.toMatch(/method: \[/);
  });

  it("the routes go through the shared token check (constant time, readAppSecret) and the server's own build", () => {
    expect(guardSrc).toMatch(
      /serveRecordRoll\(\{\s*header: req\.headers\[DEPLOY_GUARD_HEADER\],\s*configured: configuredToken\(\),/,
    );
    expect(guardSrc).toMatch(
      /serveReadRolls\(\{\s*header: req\.headers\[DEPLOY_GUARD_HEADER\],\s*configured: configuredToken\(\),/,
    );
    expect(guardSrc).toMatch(
      /return \{ env: meta\.environment\.name, revision: meta\.build\.revision, deployId: meta\.deploy\.id \};/,
    );
    const src = readFileSync(join(here, "../modules/deploy/functions/deploy-ledger.ts"), "utf8");
    expect(src).toMatch(/if \(!tokenMatches\(presented, expected\)\) return "mismatch";/);
    // The body is read only after the token check returned null.
    const serve = src.slice(src.indexOf("export async function serveRecordRoll("));
    expect(serve.indexOf("await tokenRefusal(d)")).toBeLessThan(
      serve.indexOf("await d.readBody()"),
    );
    expect(serve.indexOf("s.sha !== d.running.revision")).toBeLessThan(
      serve.indexOf("await d.stamp()"),
    );
  });

  it("the store holds the only ledger SQL: INSERTs and SELECTs, never a change or a removal; it alone sets app.deploy_ledger", () => {
    expect(storeSrc).not.toMatch(/\bUPDATE\b|\bDELETE\b|\bTRUNCATE\b|\bDROP\b|\bALTER\b/);
    // A record, its trees (r3) and a retire (r4).
    expect(storeSrc.match(/INSERT INTO/g)).toHaveLength(3);
    const setters = sourceFiles
      .filter((f) => readFileSync(f, "utf8").includes("app.deploy_ledger"))
      .map(rel);
    expect(setters).toEqual([
      "platform/config/src/modules/deploy/functions/deploy-ledger-store.ts",
    ]);
    const users = sourceFiles
      .filter((f) =>
        /from "(?:\.\.?\/)+(?:functions\/)?deploy-ledger-store"/.test(readFileSync(f, "utf8")),
      )
      .map(rel);
    expect(users).toEqual(["platform/config/src/modules/deploy/actions/deploy-guard.ts"]);
  });

  it("migration 4: append-only for everyone, RLS enabled and forced, no policy that changes or removes a row", () => {
    for (const t of ["deploy_rolls", "deploy_roll_trees"]) {
      expect(migration).toContain(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`);
      expect(migration).toContain(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;`);
      expect(migration).toMatch(new RegExp(`BEFORE UPDATE OR DELETE ON ${t}\\b`));
      expect(migration).toMatch(new RegExp(`BEFORE TRUNCATE ON ${t}\\b`));
    }
    const policies = [...migration.matchAll(/CREATE POLICY \w+ ON (\w+) FOR (\w+)/g)].map(
      (m) => `${m[1]}:${m[2]}`,
    );
    expect(policies.sort()).toEqual([
      "deploy_roll_trees:INSERT",
      "deploy_roll_trees:SELECT",
      "deploy_rolls:INSERT",
      "deploy_rolls:SELECT",
    ]);
    expect(migration).toContain("CONSTRAINT deploy_rolls_one_per_deploy UNIQUE (deploy_id)");
    expect(migration).not.toMatch(/tenant_id/);
  });
});
