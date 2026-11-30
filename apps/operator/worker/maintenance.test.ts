import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type ApiCall,
  handleMaintenance,
  MAINTENANCE_KEYS,
  type MaintenanceKv,
  readView,
  switchProblem,
} from "./maintenance.ts";
import type { BreakGlass, GroupAnswer } from "./break-glass.ts";

/* ACA-2928: Ops > Maintenance, the Worker side: the rules it checks, the API's word first,
   break-glass when the API is away (w2: ON only, operators group only, end time required and at most
   8 h; OFF needs the API), expiry, and the flush to the operator trail. */

const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const H = 3600_000;

function memoryKv(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  const kv: MaintenanceKv & { data: Map<string, string>; options: Map<string, unknown> } = {
    data,
    options: new Map(),
    async get(key) {
      return data.get(key) ?? null;
    },
    async put(key, value, options) {
      data.set(key, value);
      kv.options.set(key, options);
    },
    async delete(key) {
      data.delete(key);
    },
    async list({ prefix }) {
      return {
        keys: [...data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      };
    },
  };
  return kv;
}

const post = (body: unknown, key = "idem-1") =>
  new Request("https://staging.ops.academorix.com/ops-maintenance", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify(body),
  });
const get = () => new Request("https://staging.ops.academorix.com/ops-maintenance");

const decision = (on: boolean, until: string | null) =>
  new Response(
    JSON.stringify({ on, until, reason: "Database upgrade now", byName: "Op", at: iso(NOW) }),
    {
      status: 200,
      headers: { "content-type": "application/json" },
    },
  );

/** The Access identity with a fixed answer about the operators group. */
const OPS = "op@academorix.com";
const GROUP = "academorix-ops-break-glass";
function bg(answer: GroupAnswer = "yes", email = OPS): BreakGlass & { checks: number } {
  const b = {
    email,
    group: answer === "disabled" ? null : GROUP,
    checks: 0,
    async check() {
      b.checks++;
      return answer;
    },
  };
  return b;
}

const awayCalls: ApiCall[] = [
  async () => {
    throw new TypeError("fetch failed");
  },
  async () => new Response("", { status: 502 }),
  async () => new Response("", { status: 503 }),
  async () => new Response("", { status: 504 }),
];

const journal = (kv: { data: Map<string, string> }) =>
  [...kv.data.keys()].filter((k) => k.startsWith(MAINTENANCE_KEYS.journal));

test("the rules: a boolean, a reason of 10 to 500 characters, and for on an end time within 8 hours", () => {
  const ok = { on: true, until: iso(NOW + H), reason: "Database upgrade now" };
  assert.equal(switchProblem(ok, NOW), null);
  assert.equal(switchProblem({ ...ok, on: "yes" }, NOW), "maintenance_on_must_be_true_or_false");
  assert.equal(
    switchProblem({ ...ok, reason: "short" }, NOW),
    "maintenance_reason_must_be_10_to_500_characters",
  );
  assert.equal(
    switchProblem({ ...ok, reason: "x".repeat(501) }, NOW),
    "maintenance_reason_must_be_10_to_500_characters",
  );
  assert.equal(switchProblem({ ...ok, until: null }, NOW), "maintenance_end_time_required");
  assert.equal(
    switchProblem({ ...ok, until: iso(NOW) }, NOW),
    "maintenance_end_time_must_be_in_the_future",
  );
  assert.equal(
    switchProblem({ ...ok, until: iso(NOW + 8 * H + 1) }, NOW),
    "maintenance_end_time_at_most_8_hours",
  );
  assert.equal(switchProblem({ on: false, reason: "Upgrade finished early" }, NOW), null);
});

test("on: the API decides first, then the switch is written with KV expiry after its end", async () => {
  const kv = memoryKv();
  const sent: { path: string; init: RequestInit }[] = [];
  const call: ApiCall = async (path, init) => {
    sent.push({ path, init });
    return decision(true, iso(NOW + H));
  };
  const res = await handleMaintenance(
    post({ on: true, until: iso(NOW + H), reason: "Database upgrade now" }),
    kv,
    bg(),
    call,
    NOW,
  );
  assert.equal(res.status, 200);
  assert.equal(sent[0]!.path, "/support/operator/maintenance-switch");
  assert.equal(new Headers(sent[0]!.init.headers).get("idempotency-key"), "idem-1");
  const record = JSON.parse(kv.data.get(MAINTENANCE_KEYS.manual)!);
  assert.deepEqual(
    { on: record.on, by: record.by, audited: record.audited, until: record.until },
    { on: true, by: "Op", audited: true, until: iso(NOW + H) },
  );
  assert.deepEqual(kv.options.get(MAINTENANCE_KEYS.manual), {
    expiration: Math.ceil((NOW + H) / 1000) + 60,
  });
  const view = (await res.json()) as { on: boolean; mode: string };
  assert.deepEqual([view.on, view.mode], [true, "manual"]);
  assert.equal(journal(kv).length, 0);
});

test("a refusal from the API (step-up, roster, reason) is passed on as it came and nothing is written", async () => {
  const kv = memoryKv();
  const refusal = new Response(
    JSON.stringify({ code: "permission_denied", details: { code: "operator_step_up_required" } }),
    { status: 403 },
  );
  const res = await handleMaintenance(
    post({ on: true, until: iso(NOW + H), reason: "Database upgrade now" }),
    kv,
    bg(),
    async () => refusal,
    NOW,
  );
  assert.equal(res.status, 403);
  assert.equal(kv.data.size, 0);
  // A 500 from the API is an answer too: refused, not written, no journal.
  const res500 = await handleMaintenance(
    post({ on: true, until: iso(NOW + H), reason: "Database upgrade now" }),
    kv,
    bg(),
    async () => new Response("{}", { status: 500 }),
    NOW,
  );
  assert.equal(res500.status, 500);
  assert.equal(kv.data.size, 0);
});

test("break-glass: with the API away, an operators-group member can turn it ON, unaudited, journalled with the group", async () => {
  for (const away of awayCalls) {
    const kv = memoryKv();
    const who = bg("yes");
    const res = await handleMaintenance(
      post({ on: true, until: iso(NOW + H), reason: "API is down, holding the console" }),
      kv,
      who,
      away,
      NOW,
    );
    assert.equal(res.status, 200);
    assert.equal(who.checks, 1);
    const record = JSON.parse(kv.data.get(MAINTENANCE_KEYS.manual)!);
    assert.deepEqual([record.by, record.audited, record.until], [OPS, false, iso(NOW + H)]);
    assert.deepEqual(kv.options.get(MAINTENANCE_KEYS.manual), {
      expiration: Math.ceil((NOW + H) / 1000) + 60,
    });
    assert.equal(journal(kv).length, 1);
    const entry = JSON.parse(kv.data.get(journal(kv)[0]!)!);
    assert.deepEqual(
      [entry.kind, entry.on, entry.by, entry.until, entry.group],
      ["manual", true, OPS, iso(NOW + H), GROUP],
    );
  }
});

test("break-glass: any other Access user is refused and nothing is written", async () => {
  const cases: [GroupAnswer, number, string][] = [
    ["no", 403, "maintenance_break_glass_operators_group_only"],
    ["unknown", 503, "maintenance_break_glass_group_unverified"],
    ["disabled", 503, "maintenance_break_glass_not_configured"],
  ];
  for (const [answer, status, code] of cases) {
    const kv = memoryKv();
    const res = await handleMaintenance(
      post({ on: true, until: iso(NOW + H), reason: "API is down, holding the console" }),
      kv,
      bg(answer, "someone@academorix.com"),
      async () => new Response("", { status: 503 }),
      NOW,
    );
    assert.equal(res.status, status, answer);
    assert.equal(((await res.json()) as { details: { code: string } }).details.code, code);
    assert.equal(kv.data.size, 0, answer);
  }
  // A check that throws is "unknown": refused.
  const kv = memoryKv();
  const res = await handleMaintenance(
    post({ on: true, until: iso(NOW + H), reason: "API is down, holding the console" }),
    kv,
    {
      email: OPS,
      group: GROUP,
      check: async () => {
        throw new Error("identity endpoint blew up");
      },
    },
    async () => new Response("", { status: 503 }),
    NOW,
  );
  assert.equal(res.status, 503);
  assert.equal(kv.data.size, 0);
  // Without an Access identity (Access off), nothing is written.
  const none = memoryKv();
  const off = await handleMaintenance(
    post({ on: true, until: iso(NOW + H), reason: "API is down, holding the console" }),
    none,
    null,
    async () => new Response("", { status: 502 }),
    NOW,
  );
  assert.equal(off.status, 503);
  assert.equal(none.data.size, 0);
});

test("break-glass: OFF without the API is refused, even for the operators group, and the switch stays on", async () => {
  const manual = JSON.stringify({
    on: true,
    until: iso(NOW + H),
    reason: "API is down, holding the console",
    by: OPS,
    at: iso(NOW - 60_000),
    audited: false,
  });
  for (const away of awayCalls) {
    const kv = memoryKv({ [MAINTENANCE_KEYS.manual]: manual });
    const who = bg("yes");
    const res = await handleMaintenance(
      post({ on: false, reason: "Upgrade finished early" }),
      kv,
      who,
      away,
      NOW,
    );
    assert.equal(res.status, 503);
    assert.equal(
      ((await res.json()) as { details: { code: string } }).details.code,
      "maintenance_off_needs_the_api",
    );
    assert.equal(kv.data.get(MAINTENANCE_KEYS.manual), manual);
    assert.equal(journal(kv).length, 0);
    // The group is never even asked: OFF has no break-glass.
    assert.equal(who.checks, 0);
  }
});

test("break-glass: the end time is required and at most 8 hours away; refused before anything is asked", async () => {
  const cases: [unknown, string][] = [
    [undefined, "maintenance_end_time_required"],
    [null, "maintenance_end_time_required"],
    ["later", "maintenance_end_time_required"],
    [iso(NOW), "maintenance_end_time_must_be_in_the_future"],
    [iso(NOW + 8 * H + 1), "maintenance_end_time_at_most_8_hours"],
    [iso(NOW + 24 * H), "maintenance_end_time_at_most_8_hours"],
  ];
  for (const [until, code] of cases) {
    const kv = memoryKv();
    const who = bg("yes");
    let called = false;
    const res = await handleMaintenance(
      post({ on: true, until, reason: "API is down, holding the console" }),
      kv,
      who,
      async () => {
        called = true;
        return new Response("", { status: 503 });
      },
      NOW,
    );
    assert.equal(res.status, 400, String(until));
    assert.equal(((await res.json()) as { details: { code: string } }).details.code, code);
    assert.deepEqual([called, who.checks, kv.data.size], [false, 0, 0]);
  }
  // Exactly 8 hours is allowed.
  const kv = memoryKv();
  const res = await handleMaintenance(
    post({ on: true, until: iso(NOW + 8 * H), reason: "API is down, holding the console" }),
    kv,
    bg("yes"),
    async () => new Response("", { status: 503 }),
    NOW,
  );
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(kv.data.get(MAINTENANCE_KEYS.manual)!).until, iso(NOW + 8 * H));
});

test("with the API up, the group is never asked: the API's word decides", async () => {
  const kv = memoryKv();
  const who = bg("no");
  const res = await handleMaintenance(
    post({ on: true, until: iso(NOW + H), reason: "Database upgrade now" }),
    kv,
    who,
    async () => decision(true, iso(NOW + H)),
    NOW,
  );
  assert.equal(res.status, 200);
  assert.equal(who.checks, 0);
  assert.equal(JSON.parse(kv.data.get(MAINTENANCE_KEYS.manual)!).audited, true);
});

test("off removes the manual switch; a bad request never reaches the API; no binding is 'not configured'", async () => {
  const kv = memoryKv({
    [MAINTENANCE_KEYS.manual]: JSON.stringify({
      on: true,
      until: iso(NOW + H),
      reason: "r",
      by: "Op",
      at: iso(NOW),
      audited: true,
    }),
  });
  const res = await handleMaintenance(
    post({ on: false, reason: "Upgrade finished early" }),
    kv,
    bg(),
    async () => decision(false, null),
    NOW,
  );
  assert.equal(res.status, 200);
  assert.equal(kv.data.has(MAINTENANCE_KEYS.manual), false);
  let called = false;
  const bad = await handleMaintenance(
    post({ on: true, reason: "Database upgrade now" }),
    kv,
    bg(),
    async () => {
      called = true;
      return decision(true, null);
    },
    NOW,
  );
  assert.equal(bad.status, 400);
  assert.equal(called, false);
  const none = await handleMaintenance(
    post({ on: false, reason: "Upgrade finished early" }),
    undefined,
    bg(),
    async () => decision(false, null),
    NOW,
  );
  assert.equal(none.status, 503);
  const view = await (
    await handleMaintenance(get(), undefined, null, async () => decision(false, null), NOW)
  ).json();
  assert.equal((view as { configured: boolean }).configured, false);
});

test("the view: a manual switch past its end reads off; automatic shows with its streak", async () => {
  const kv = memoryKv({
    [MAINTENANCE_KEYS.manual]: JSON.stringify({
      on: true,
      until: iso(NOW - 1),
      reason: "r",
      by: "Op",
      at: iso(NOW - H),
      audited: true,
    }),
    [MAINTENANCE_KEYS.auto]: JSON.stringify({
      on: true,
      streak: 5,
      since: iso(NOW - 3 * 60_000),
      checkedAt: iso(NOW),
    }),
  });
  const v = await readView(kv, NOW);
  assert.deepEqual([v.on, v.mode, v.manual, v.auto?.streak], [true, "auto", null, 5]);
});

test("a read hands waiting journal entries to the operator trail and deletes them only on its yes", async () => {
  const kv = memoryKv({
    [`${MAINTENANCE_KEYS.journal}${iso(NOW)}:aaaa1111`]: JSON.stringify({
      kind: "auto",
      on: true,
      at: iso(NOW),
      streak: 3,
    }),
    [`${MAINTENANCE_KEYS.journal}${iso(NOW + 1)}:bbbb2222`]: JSON.stringify({
      kind: "auto",
      on: false,
      at: iso(NOW + 1),
      streak: 0,
    }),
  });
  const bodies: unknown[] = [];
  const down: ApiCall = async () => new Response("", { status: 503 });
  let v = (await (await handleMaintenance(get(), kv, bg(), down, NOW)).json()) as {
    waiting: number;
  };
  assert.equal(v.waiting, 2);
  const up: ApiCall = async (path, init) => {
    assert.equal(path, "/support/operator/maintenance-switch/journal");
    bodies.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ recorded: 2 }), { status: 200 });
  };
  v = (await (await handleMaintenance(get(), kv, bg(), up, NOW)).json()) as {
    waiting: number;
  };
  assert.equal(v.waiting, 0);
  assert.deepEqual(
    (bodies[0] as { entries: { on: boolean }[] }).entries.map((e) => e.on),
    [true, false],
  );
});
