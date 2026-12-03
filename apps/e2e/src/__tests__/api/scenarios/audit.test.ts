import { randomBytes } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";

/*
 * audit: read-only, tamper-evident log. `audit.view` is owner/admin; reveal needs the restricted
 * `audit.reveal_pii` / `audit.reveal_special` (the DSL rota - the demo owner and branch manager
 * hold a dsl grant), needs a reason, and is itself audited as `record.viewed`. Nothing updates
 * an event: corrections are new events (services/platform/audit/AGENTS.md).
 */
const SERVICE = "audit";
const DENIED = [401, 403, 404];

// --- local helpers (shared helpers are owned by another agent) ----------------------------------
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asRecord) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const missingId = (prefix: string): string =>
  `${prefix}_0${Array.from({ length: 25 }, () => "0123456789abcdefghjkmnpqrstvwxyz"[Math.floor(Math.random() * 32)]).join("")}`;

function must(
  res: ApiResponse,
  persona: string,
  cond: boolean,
  summary: string,
  severity: Severity = "wrong-status",
  body?: unknown,
): void {
  if (!cond)
    record({
      severity: res.status >= 500 ? "5xx" : severity,
      check: "scenario",
      service: SERVICE,
      endpoint: `${res.method} ${res.path}`,
      method: res.method,
      path: res.path,
      persona,
      summary,
      request: { body },
      res,
    });
  expect(
    cond,
    `${summary} :: ${res.method} ${res.path} -> ${res.status} ${res.code ?? ""} ${res.message ?? ""}`,
  ).toBe(true);
}
const ok = (
  res: ApiResponse,
  persona: string,
  what: string,
  body?: unknown,
): Record<string, unknown> => {
  must(
    res,
    persona,
    res.status >= 200 && res.status < 300,
    `${what} should succeed`,
    "wrong-status",
    body,
  );
  return asRecord(res.json);
};
const refused = (
  res: ApiResponse,
  persona: string,
  what: string,
  statuses: number[] = DENIED,
): void =>
  must(res, persona, statuses.includes(res.status), `${what}: expected ${statuses.join("/")}`);
const invalid = (res: ApiResponse, persona: string, what: string, body?: unknown): void =>
  must(
    res,
    persona,
    res.status >= 400 && res.status < 500 && !!res.code,
    `${what}: expected a 4xx with an error code`,
    "wrong-status",
    body,
  );

const log = async (c: ApiClient, query: Record<string, string | number> = {}) =>
  c.get("/audit/log", { query });
/** Fields no audit view carries on the wire (ACA-4009); the chain is verified server-side. */
const CHAIN_FIELDS = ["hash", "prevHash", "contentDigest"] as const;

// ------------------------------------------------------------------------------------------------
test.describe("audit log", () => {
  test("read, shape, hash chain, newest-first order, filters and cursor paging", async ({ as }) => {
    const owner = await as("owner");
    const r = await log(owner, { limit: 20 });
    const page = ok(r, "owner", "read the log");
    const items = arr(page.items);
    test.skip(items.length < 3, "the seed has too few audit events");
    must(
      r,
      "owner",
      Array.isArray(page.actors) && Array.isArray(page.scopes) && !!page.canReveal,
      "page has actors, scopes and canReveal",
      "schema-gap",
    );
    must(r, "owner", asRecord(page.chain).ok === true, "the chain is intact");
    const seqs = items.map((i) => Number(i.seq));
    must(
      r,
      "owner",
      seqs.every((s, i) => i === 0 || s < seqs[i - 1]!),
      "newest first (seq strictly descending)",
    );
    for (const i of items.slice(0, 5)) {
      must(
        r,
        "owner",
        !!i.id &&
          !!str(i.action) &&
          !!asRecord(i.target).type &&
          !!str(i.occurredAt) &&
          !!asRecord(i.actor).name,
        `event ${str(i.id)} has id, action, target, time and actor`,
        "schema-gap",
      );
      must(
        r,
        "owner",
        str(i.scopePath).length > 0 && str(i.tenantId).length > 0,
        "event carries tenant and scope",
        "schema-gap",
      );
    }
    // ACA-4009: no view carries the chain fields (each is a hash over what a masked view
    // withholds); the chain is checked on the server instead.
    for (const i of items)
      must(
        r,
        "owner",
        CHAIN_FIELDS.every((f) => !Object.hasOwn(i, f)),
        `event ${str(i.id)} carries no hash, prevHash or contentDigest`,
        "isolation",
      );
    const verified = await owner.post("/audit/verify");
    must(
      verified,
      "owner",
      ok(verified, "owner", "verify").ok === true,
      "the server's chain check passes",
    );

    // Cursor paging: disjoint, still descending.
    const p1 = ok(await log(owner, { limit: 2 }), "owner", "page one");
    must(
      r,
      "owner",
      arr(p1.items).length === 2 && typeof p1.nextCursor === "string",
      "limit 2 yields two items and a cursor",
    );
    const p2 = ok(await log(owner, { limit: 2, cursor: str(p1.nextCursor) }), "owner", "page two");
    const ids1 = arr(p1.items).map((i) => i.id);
    must(
      r,
      "owner",
      arr(p2.items).every((i) => !ids1.includes(i.id)),
      "page two is disjoint from page one",
    );
    must(
      r,
      "owner",
      arr(p2.items).every((i) => Number(i.seq) < Number(arr(p1.items).at(-1)!.seq)),
      "page two continues below page one",
    );

    // limit clamps.
    const big = await log(owner, { limit: 1000 });
    must(big, "owner", arr(asRecord(big.json).items).length <= 100, "limit is capped at 100");
    const one = await log(owner, { limit: 0 });
    must(
      one,
      "owner",
      one.status === 200 ? arr(asRecord(one.json).items).length <= 1 : one.status === 400,
      "limit 0 is clamped to 1 or refused",
    );
    invalid(await log(owner, { limit: "lots" }), "owner", "a non-numeric limit");

    // Filters return only matching rows.
    const sample = items[0]!;
    const byAction = await log(owner, { action: str(sample.action), limit: 50 });
    must(
      byAction,
      "owner",
      arr(asRecord(byAction.json).items).length > 0 &&
        arr(asRecord(byAction.json).items).every((i) => i.action === sample.action),
      "the action filter only returns that action",
    );
    const byTarget = await log(owner, {
      targetType: str(asRecord(sample.target).type),
      targetId: str(asRecord(sample.target).id),
      limit: 50,
    });
    must(
      byTarget,
      "owner",
      arr(asRecord(byTarget.json).items).some((i) => i.id === sample.id) &&
        arr(asRecord(byTarget.json).items).every(
          (i) => asRecord(i.target).id === asRecord(sample.target).id,
        ),
      "the target filter only returns that record's events",
    );
    const byActor = str(asRecord(sample.actor).userId);
    if (byActor) {
      const l = await log(owner, { actorUserId: byActor, limit: 50 });
      must(
        l,
        "owner",
        arr(asRecord(l.json).items).every((i) => asRecord(i.actor).userId === byActor),
        "the actor filter only returns that actor",
      );
    }
    const q = str(asRecord(sample.actor).name).split(" ")[0] ?? "";
    if (q.length >= 2) {
      const l = await log(owner, { q, limit: 50 });
      must(
        l,
        "owner",
        arr(asRecord(l.json).items).length > 0,
        "free-text search finds an actor by name",
      );
      noServerErrorFor(l, "q search");
    }
    const future = await log(owner, {
      from: new Date(Date.now() + 86_400_000 * 365).toISOString(),
      limit: 5,
    });
    must(
      future,
      "owner",
      arr(asRecord(future.json).items).length === 0,
      "a window in the future is empty",
    );
    const past = await log(owner, {
      to: new Date(Date.now() - 86_400_000 * 365 * 30).toISOString(),
      limit: 5,
    });
    must(
      past,
      "owner",
      arr(asRecord(past.json).items).length === 0,
      "a window 30 years ago is empty",
    );
    // `q` with LIKE wildcards matches literally, never everything.
    const wild = await log(owner, { q: "%%%___", limit: 5 });
    must(
      wild,
      "owner",
      wild.status === 200 && arr(asRecord(wild.json).items).length === 0,
      "LIKE wildcards in q are escaped",
    );

    // Bad input is a 4xx with a code.
    invalid(await log(owner, { action: "not.an.action" }), "owner", "unknown action");
    invalid(await log(owner, { cursor: "garbage" }), "owner", "invalid cursor");
    invalid(await log(owner, { scopePath: "a b c" }), "owner", "invalid scope path");
    invalid(
      await log(owner, { scopePath: "someone.elses.scope" }),
      "owner",
      "scope path outside the grants",
    );
    invalid(await log(owner, { from: "not-a-date" }), "owner", "unparseable from");
    invalid(await log(owner, { to: "yesterday-ish" }), "owner", "unparseable to");
    function noServerErrorFor(res: ApiResponse, what: string) {
      must(res, "owner", res.status < 500, `${what}: no server error`, "5xx");
    }
  });

  test("role matrix: only owner and admin read; tenant B reads only its own", async ({
    as,
    tenantB,
  }) => {
    const owner = await as("owner");
    for (const p of ["owner", "admin"] as const)
      ok(await log(await as(p), { limit: 3 }), p, `${p} reads the log`);
    for (const p of [
      "branchManager",
      "finance",
      "coach",
      "frontDesk",
      "medical",
      "guardian",
      "athlete",
    ] as const) {
      const c = await as(p);
      refused(await log(c), p, `${p} reads the log`, [403]);
      refused(await c.post("/audit/verify"), p, `${p} verifies the chain`, [403]);
      refused(
        await c.post("/audit/reveal", { eventId: missingId("aud"), reason: "just because" }),
        p,
        `${p} reveals`,
        [403],
      );
    }
    const a = arr(asRecord((await log(owner, { limit: 100 })).json).items);
    const bRes = await log(tenantB, { limit: 100 });
    const b = arr(asRecord(bRes.json).items);
    noServerErrorB(bRes);
    must(
      bRes,
      "tenantB",
      b.every((i) => !a.some((x) => x.id === i.id)),
      "no event appears in both academies' logs",
      "isolation",
    );
    must(
      bRes,
      "tenantB",
      b.every((i) => i.tenantId !== a[0]?.tenantId),
      "B's events carry B's tenant id",
      "isolation",
    );
    must(bRes, "tenantB", asRecord(asRecord(bRes.json).chain).ok !== false, "B's chain is its own");
    if (a[0]) {
      const target = asRecord(a[0].target);
      const hist = await tenantB.get(`/audit/history/${str(target.type)}/${str(target.id)}`);
      must(
        hist,
        "tenantB",
        hist.status < 500 && arr(asRecord(hist.json).items).length === 0,
        "A's record history is empty for B",
        "isolation",
      );
      const byId = await log(tenantB, { targetId: str(target.id) });
      must(
        byId,
        "tenantB",
        arr(asRecord(byId.json).items).length === 0,
        "filtering B's log by A's target id finds nothing",
        "isolation",
      );
      refused(
        await tenantB.post("/audit/reveal", {
          eventId: str(a[0].id),
          reason: "cross-tenant probe",
        }),
        "tenantB",
        "B reveals A's event",
        [403, 404],
      );
    }
    // A client-sent tenant never widens the log.
    const sneaky = await tenantB.get("/audit/log", {
      query: { limit: 100, tenantId: str(a[0]?.tenantId) },
      headers: { "X-Tenant-Id": str(a[0]?.tenantId), "X-Scope-Path": "root" },
    });
    must(
      sneaky,
      "tenantB",
      arr(asRecord(sneaky.json).items).every((i) => !a.some((x) => x.id === i.id)),
      "client-sent tenant/scope hints are ignored",
      "isolation",
    );
    function noServerErrorB(res: ApiResponse) {
      must(res, "tenantB", res.status < 500, "B reads its log: no server error", "5xx");
    }
  });

  test("there is no way to change or delete an event", async ({ as }) => {
    const owner = await as("owner");
    const first = arr(asRecord((await log(owner, { limit: 1 })).json).items)[0];
    test.skip(!first, "no audit events");
    for (const [m, path] of [
      ["PUT", "/audit/log"],
      ["PATCH", "/audit/log"],
      ["DELETE", "/audit/log"],
      ["DELETE", `/audit/log/${str(first!.id)}`],
      ["PUT", `/audit/reveal`],
      ["POST", "/audit/log"],
    ] as const) {
      const res = await owner.call(m, path, { body: { id: first!.id } });
      must(
        res,
        "owner",
        res.status >= 400 && res.status < 500,
        `${m} ${path} must not succeed or fail with a server error`,
      );
    }
    const after = arr(
      asRecord((await log(owner, { targetId: str(asRecord(first!.target).id), limit: 100 })).json)
        .items,
    ).find((i) => i.id === first!.id);
    // The view carries no hash (ACA-4009): compare what it shows, then let the server re-check
    // the chain over the stored events.
    const shown = (i: Record<string, unknown> | undefined) =>
      i ? JSON.stringify([i.seq, i.action, i.occurredAt, i.changes, i.target]) : "missing";
    must(
      await log(owner, { limit: 1 }),
      "owner",
      shown(after) === shown(first),
      "the event is unchanged after the attempts",
      "isolation",
    );
    const verified = await owner.post("/audit/verify");
    must(
      verified,
      "owner",
      ok(verified, "owner", "verify").ok === true,
      "the chain still verifies after the attempts",
      "isolation",
    );
  });

  test("verify re-checks the whole chain", async ({ as }) => {
    for (const p of ["owner", "admin"] as const) {
      const c = await as(p);
      const r = await c.post("/audit/verify");
      const v = ok(r, p, "verify");
      must(
        r,
        p,
        v.ok === true && Number(v.count) > 0 && !Object.hasOwn(v, "headHash"),
        "chain verifies with a count and no head hash (ACA-4009)",
      );
      const again = ok(await c.post("/audit/verify"), p, "verify again");
      must(
        r,
        p,
        again.count !== undefined && Number(again.count) >= Number(v.count),
        "the count never shrinks",
      );
    }
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("audit history and reveal", () => {
  test("record history lists a record's events; masking holds for those who may not reveal", async ({
    as,
  }) => {
    const owner = await as("owner");
    const admin = await as("admin");
    const items = arr(asRecord((await log(owner, { limit: 100 })).json).items);
    const sample = items.find((i) => arr(i.changes).length > 0) ?? items[0];
    test.skip(!sample, "no audit events");
    const target = asRecord(sample!.target);
    const r = await owner.get(`/audit/history/${str(target.type)}/${str(target.id)}`);
    const h = ok(r, "owner", "record history");
    must(
      r,
      "owner",
      h.targetType === target.type && h.targetId === target.id,
      "history echoes the target",
    );
    must(
      r,
      "owner",
      arr(h.items).some((i) => i.id === sample!.id),
      "history contains the event",
    );
    must(
      r,
      "owner",
      arr(h.items).every(
        (i) =>
          asRecord(i.target).id === target.id ||
          asRecord(asRecord(i.target).parent).id === target.id ||
          asRecord(i.target).athleteId === target.id,
      ),
      "history only holds events on that record or its children",
    );
    const none = ok(
      await owner.get(`/audit/history/athlete/${missingId("ath")}`),
      "owner",
      "history of an unknown record",
    );
    must(r, "owner", arr(none.items).length === 0, "an unknown record has an empty history");

    // Masking: whoever lacks a reveal grant never receives masked classes' values.
    for (const [name, c] of [
      ["admin", admin],
      ["owner", owner],
    ] as const) {
      const page = asRecord((await log(c, { limit: 100 })).json);
      const can = asRecord(page.canReveal);
      for (const e of arr(page.items))
        for (const ch of arr(e.changes)) {
          const cls = str(ch.class);
          const mayRead =
            cls === "special" ? can.special === true : cls === "pii" ? can.pii === true : true;
          if (!mayRead)
            must(
              await log(c, { limit: 1 }),
              name,
              ch.masked === true &&
                [ch.before, ch.after].every((v) => v === undefined || v === "••••••"),
              `${name}: a ${cls} value is masked (no value, or the mask only) (event ${str(e.id)}, field ${str(ch.field)})`,
              "isolation",
            );
        }
    }
    // Guardians and athletes (athletes.view own-children/self) must not read other people's history.
    const guardianKid = arr(
      asRecord((await (await as("guardian")).get("/people/athletes")).json).items,
    ).map((i) => str(asRecord(i.athlete).id));
    const other = arr(asRecord((await owner.get("/people/athletes")).json).items)
      .map((i) => str(asRecord(i.athlete).id))
      .find((id) => !guardianKid.includes(id));
    if (other)
      // Medical staff hold `athletes.view` across their scope (roles.ts), so every athlete there is theirs.
      for (const p of ["guardian", "athlete"] as const) {
        const res = await (await as(p)).get(`/audit/history/athlete/${other}`);
        must(
          res,
          p,
          res.status >= 400 || arr(asRecord(res.json).items).length === 0,
          `${p} sees no history of an athlete that is not theirs`,
          "isolation",
        );
      }
    for (const p of ["finance", "coach"] as const) {
      const res = await (await as(p)).get(`/audit/history/athlete/${other ?? missingId("ath")}`);
      must(res, p, res.status < 500, `${p} history read: no server error`, "5xx");
    }
  });

  test("reveal: reason required, audited once per Idempotency-Key, consistent with canReveal", async ({
    as,
  }) => {
    const owner = await as("owner");
    const page = asRecord((await log(owner, { limit: 20 })).json);
    const can = asRecord(page.canReveal);
    const sample = arr(page.items)[0];
    test.skip(!sample, "no audit events");
    const reason = `e2e-${randomBytes(4).toString("hex")} checking the reveal flow`;
    const key = `e2e-reveal-${Date.now()}`;
    const body = { eventId: str(sample!.id), reason };
    const r = await owner.post("/audit/reveal", body, { idempotencyKey: key });
    if (can.pii !== true && can.special !== true) {
      refused(r, "owner", "reveal without a reveal grant", [403]);
      return;
    }
    const e = ok(r, "owner", "reveal", body);
    must(r, "owner", e.id === sample!.id, "reveal returns the same event");
    const again = ok(
      await owner.post("/audit/reveal", body, { idempotencyKey: key }),
      "owner",
      "reveal again with the same key",
    );
    must(r, "owner", again.id === e.id, "same key, same answer");

    // Audited as record.viewed with the reason, exactly once.
    await expect
      .poll(
        async () =>
          arr(
            asRecord((await log(owner, { action: "record.viewed", limit: 50 })).json).items,
          ).filter((i) => str(i.reason).includes(reason)).length,
        { timeout: 20_000, message: "the reveal is audited as record.viewed" },
      )
      .toBe(1);

    // Validation.
    for (const bad of ["", "ab", "  x "])
      invalid(
        await owner.post("/audit/reveal", { eventId: str(sample!.id), reason: bad }),
        "owner",
        `reason "${bad}"`,
      );
    refused(
      await owner.post("/audit/reveal", { eventId: missingId("aud"), reason: "no such event" }),
      "owner",
      "reveal an unknown event",
      [404],
    );
    invalid(
      await owner.post("/audit/reveal", { eventId: "not-an-id", reason: "malformed id" }),
      "owner",
      "reveal a malformed event id",
    );
    invalid(
      await owner.post("/audit/reveal", { reason: "no event" }),
      "owner",
      "reveal without an event id",
    );
    invalid(
      await owner.post("/audit/reveal", body, { idempotencyKey: false }),
      "owner",
      "reveal without Idempotency-Key",
    );
    // Admin has no DSL grant: whatever its canReveal says, the endpoint must agree.
    const admin = await as("admin");
    const aCan = asRecord(asRecord((await log(admin, { limit: 1 })).json).canReveal);
    const ar = await admin.post("/audit/reveal", {
      eventId: str(sample!.id),
      reason: "admin probing reveal",
    });
    if (aCan.pii !== true && aCan.special !== true)
      refused(ar, "admin", "admin reveals without a grant", [403]);
    else ok(ar, "admin", "admin reveals with a grant");
  });

  test("writes are audited with actor, target and idempotency key", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const key = `e2e-audited-${Date.now()}`;
    const name = unique("audited");
    const saved = ok(
      await owner.post(
        "/reports/saved",
        { name, key: "attendance", filters: { period: "12w" }, groupBy: "team", shared: false },
        { idempotencyKey: key },
      ),
      "owner",
      "save a report (an audited write)",
    );
    cleanup.add("remove", () => owner.delete(`/reports/saved/${String(saved.id)}`));
    await expect
      .poll(
        async () =>
          arr(asRecord((await log(owner, { targetId: String(saved.id), limit: 20 })).json).items)
            .length,
        { timeout: 20_000, message: "the write reaches the audit log" },
      )
      .toBeGreaterThan(0);
    const ev = arr(
      asRecord((await log(owner, { targetId: String(saved.id), limit: 20 })).json).items,
    )[0]!;
    const res = await log(owner, { limit: 1 });
    must(
      res,
      "owner",
      ev.action === "report.saved" && asRecord(ev.target).label === name,
      "the event names the action and the record",
    );
    must(
      res,
      "owner",
      !!asRecord(ev.actor).name && asRecord(ev.actor).userId !== null,
      "the event names the actor",
    );
    must(res, "owner", ev.idempotencyKey === key, "the event keeps the request's Idempotency-Key");
    // Retrying the write adds no second event.
    ok(
      await owner.post(
        "/reports/saved",
        { name, key: "attendance", filters: { period: "12w" }, groupBy: "team", shared: false },
        { idempotencyKey: key },
      ),
      "owner",
      "retry the write",
    );
    const count = arr(
      asRecord((await log(owner, { targetId: String(saved.id), limit: 20 })).json).items,
    ).length;
    must(res, "owner", count === 1, "a retried write is audited once");
    expect(
      ev.occurredAt && Math.abs(Date.now() - Date.parse(str(ev.occurredAt))) < 5 * 60_000,
      "event time is current",
    ).toBeTruthy();
  });
});
