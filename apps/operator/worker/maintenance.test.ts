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

/* ACA-2928: Ops > Maintenance, the Worker side: the rules it checks, the API's word first, the
   journal when the API is away, expiry, and the flush to the operator trail. */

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
    "op@academorix.com",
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
    "op@academorix.com",
    async () => refusal,
    NOW,
  );
  assert.equal(res.status, 403);
  assert.equal(kv.data.size, 0);
  // A 500 from the API is an answer too: refused, not written, no journal.
  const res500 = await handleMaintenance(
    post({ on: true, until: iso(NOW + H), reason: "Database upgrade now" }),
    kv,
    "op@academorix.com",
    async () => new Response("{}", { status: 500 }),
    NOW,
  );
  assert.equal(res500.status, 500);
  assert.equal(kv.data.size, 0);
});

test("the API away: the switch is still written for the person Access let in, unaudited, with a journal entry", async () => {
  for (const away of [
    async () => {
      throw new TypeError("fetch failed");
    },
    async () => new Response("", { status: 503 }),
  ] as ApiCall[]) {
    const kv = memoryKv();
    const res = await handleMaintenance(
      post({ on: true, until: iso(NOW + H), reason: "API is down, holding the console" }),
      kv,
      "op@academorix.com",
      away,
      NOW,
    );
    assert.equal(res.status, 200);
    const record = JSON.parse(kv.data.get(MAINTENANCE_KEYS.manual)!);
    assert.deepEqual([record.by, record.audited], ["op@academorix.com", false]);
    assert.equal(journal(kv).length, 1);
    const entry = JSON.parse(kv.data.get(journal(kv)[0]!)!);
    assert.deepEqual([entry.kind, entry.on, entry.by], ["manual", true, "op@academorix.com"]);
  }
  // Without an Access identity (Access off), nothing is written.
  const kv = memoryKv();
  const res = await handleMaintenance(
    post({ on: true, until: iso(NOW + H), reason: "API is down, holding the console" }),
    kv,
    null,
    async () => new Response("", { status: 502 }),
    NOW,
  );
  assert.equal(res.status, 503);
  assert.equal(kv.data.size, 0);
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
    "op@academorix.com",
    async () => decision(false, null),
    NOW,
  );
  assert.equal(res.status, 200);
  assert.equal(kv.data.has(MAINTENANCE_KEYS.manual), false);
  let called = false;
  const bad = await handleMaintenance(
    post({ on: true, reason: "Database upgrade now" }),
    kv,
    "op@academorix.com",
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
    "op@academorix.com",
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
  let v = (await (await handleMaintenance(get(), kv, "op@academorix.com", down, NOW)).json()) as {
    waiting: number;
  };
  assert.equal(v.waiting, 2);
  const up: ApiCall = async (path, init) => {
    assert.equal(path, "/support/operator/maintenance-switch/journal");
    bodies.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ recorded: 2 }), { status: 200 });
  };
  v = (await (await handleMaintenance(get(), kv, "op@academorix.com", up, NOW)).json()) as {
    waiting: number;
  };
  assert.equal(v.waiting, 0);
  assert.deepEqual(
    (bodies[0] as { entries: { on: boolean }[] }).entries.map((e) => e.on),
    [true, false],
  );
});
