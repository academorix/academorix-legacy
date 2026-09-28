import { REDACTED_VISITOR_NAME } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

// Same Wednesday-afternoon anchor as safety.test.ts / client.test.ts.
const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const client = (now = NOW) => createFixtureClient({ latencyMs: 0, now });
const as = async (c: ReturnType<typeof client>, email: string) => {
  await c.signIn({ email });
  return c;
};
const u10Today = (c: ReturnType<typeof client>) =>
  c.world.events.find(
    (e) =>
      e.teamId === "tea_u10" &&
      e.status === "scheduled" &&
      e.startsAt.slice(0, 10) === NOW.toISOString().slice(0, 10) &&
      e.endsAt > NOW.toISOString(),
  )!;

describe("reception board", () => {
  it("shows the desk today's sessions with arrivals from the safety timeline", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const ev = u10Today(c);
    const b = await c.receptionBoard();
    const s = b.sessions.find((x) => x.eventId === ev.id)!;
    expect(s.canCheckIn).toBe(true);
    expect(s.arrivals.find((a) => a.athleteId === "ath_adam")?.state).toBe("expected");
    // Names + relationship only at the desk: never phone numbers or codes.
    expect(JSON.stringify(s.arrivals)).not.toMatch(/phone|482913/);
    expect(b.can).toMatchObject({
      checkIn: true,
      visitors: true,
      approvals: true,
      takePayment: true,
    });
    expect(b.visitorsOnSite).toBeGreaterThan(0);
    expect(b.visitorAlerts).toBe(1);
  });

  it("gives a head coach their own teams only, and families nothing", async () => {
    const c = await as(client(), "omar@elite.academy");
    const b = await c.receptionBoard();
    const teams = new Set(
      b.sessions.map((s) => c.world.events.find((e) => e.id === s.eventId)!.teamId),
    );
    expect([...teams]).toEqual(["tea_u10"]);
    expect(b.can.visitors).toBe(false);
    await as(c, "sara@elite.academy");
    expect(await code(c.receptionBoard())).toBe("permission_denied");
  });

  it("checks in at the desk through safety — arrival and check-in only", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const ev = u10Today(c);
    const s = await c.deskCheckIn({
      idempotencyKey: key(),
      eventId: ev.id,
      athleteIds: ["ath_adam"],
      stage: "checked_in",
    });
    expect(s.arrivals.find((a) => a.athleteId === "ath_adam")?.state).toBe("checked_in");
    expect(s.counts.here).toBeGreaterThanOrEqual(1);
    expect(
      await code(
        c.deskCheckIn({
          idempotencyKey: key(),
          eventId: ev.id,
          athleteIds: ["ath_adam"],
          stage: "running" as never,
        }),
      ),
    ).toBe("invalid_argument");
    // The desk can't start the session through safety's API either.
    expect(
      await code(
        c.advanceSession({
          idempotencyKey: key(),
          eventId: ev.id,
          athleteIds: [],
          stage: "running",
        }),
      ),
    ).toBe("permission_denied");
    // The family's live tracker sees the desk's mark.
    await as(c, "sara@elite.academy");
    expect((await c.sessionTracker("ath_adam")).stage).toBe("checked_in");
  });

  it("verifies a pickup at the desk under safety's rules", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const ev = u10Today(c);
    const r = await c.deskVerifyPickup({
      idempotencyKey: key(),
      eventId: ev.id,
      presented: { kind: "code", code: "482913" },
    });
    expect(r).toMatchObject({ outcome: "released", athleteId: "ath_adam" });
    const blocked = await c.deskVerifyPickup({
      idempotencyKey: key(),
      eventId: ev.id,
      athleteId: "ath_adam",
      presented: { kind: "unknown", description: "Man in a red cap" },
    });
    expect(blocked).toMatchObject({ outcome: "blocked", alerted: true });
  });

  it("finds walk-ins across athletes and guardians with today's session and balance", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const hits = await c.walkInLookup({ q: "Mansoori" });
    const adam = hits.find((h) => h.id === "ath_adam")!;
    expect(adam.kind).toBe("athlete");
    expect(adam.todaySession?.state).toBe("expected");
    expect(adam.payerUserId).toBe("usr_sara");
    const sara = hits.find((h) => h.id === "usr_sara")!;
    expect(sara.children.map((k) => k.id)).toEqual(
      expect.arrayContaining(["ath_adam", "ath_layla"]),
    );
    expect(await c.walkInLookup({ q: "a" })).toEqual([]);
    await as(c, "omar@elite.academy");
    expect(await code(c.walkInLookup({ q: "adam" }))).toBe("permission_denied");
  });
});

describe("visitor log", () => {
  it("flags a visitor near minors until an escort is assigned", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const log = await c.visitorLog();
    const contractor = log.onSite.find((v) => v.purpose === "contractor")!;
    expect(contractor.flags).toEqual(["unescorted_with_minors"]);
    const escorted = await c.assignVisitorEscort({
      idempotencyKey: key(),
      visitorId: contractor.id,
      escortUserId: "usr_hessa",
    });
    expect(escorted.flags).toEqual([]);
    expect(escorted.escortName).toBe("Hessa Al Suwaidi");
  });

  it("signs a visitor in with the next badge and out once", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const before = await c.visitorLog();
    const v = await c.checkInVisitor({
      idempotencyKey: key(),
      name: "Nadia R.",
      purpose: "tour",
      hostName: "Reem Aziz",
      area: "Pool deck",
    });
    expect(v.badge).toBe(before.nextBadge);
    expect(v.nearMinors).toBe(true);
    expect(v.flags).toContain("unescorted_with_minors");
    const out = await c.checkOutVisitor({ idempotencyKey: key(), visitorId: v.id });
    expect(out.outAt).not.toBeNull();
    expect(out.retainUntil).not.toBeNull();
    expect(await code(c.checkOutVisitor({ idempotencyKey: key(), visitorId: v.id }))).toBe(
      "failed_precondition",
    );
  });

  it("keeps PII minimal and redacts after retention", async () => {
    const c = await as(client(), "hessa@elite.academy");
    expect(
      await code(
        c.checkInVisitor({
          idempotencyKey: key(),
          name: "Ali 0501234567",
          purpose: "meeting",
          hostName: "Reem",
          area: "Office",
        }),
      ),
    ).toBe("invalid_argument");
    const log = await c.visitorLog();
    expect(log.recent.some((v) => v.name === REDACTED_VISITOR_NAME && v.company === null)).toBe(
      true,
    );
    expect(log.retentionDays).toBe(30);
  });

  it("is the desk's: coaches and families can't read or write it", async () => {
    const c = await as(client(), "omar@elite.academy");
    expect(await code(c.visitorLog())).toBe("permission_denied");
    expect(
      await code(
        c.checkInVisitor({
          idempotencyKey: key(),
          name: "X Y",
          purpose: "meeting",
          hostName: "Z",
          area: "Office",
        }),
      ),
    ).toBe("permission_denied");
  });
});

describe("day passes", () => {
  it("sells a walk-in pass as a commerce order, under the venue's daily capacity", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const courts = (await c.dayPassVenues()).find((v) => v.id === "dpv_courts")!;
    expect(courts.remaining).toBe(1);
    const k = key();
    const sale = await c.sellDayPass({
      idempotencyKey: k,
      venueId: "dpv_courts",
      validOn: courts.date,
      holderNames: ["Omar B."],
      payerUserId: null,
    });
    expect(sale.passes).toHaveLength(1);
    expect(sale.total.amountMinor).toBeGreaterThanOrEqual(7500);
    // A replay returns the same sale (no second order).
    const again = await c.sellDayPass({
      idempotencyKey: k,
      venueId: "dpv_courts",
      validOn: courts.date,
      holderNames: ["Omar B."],
      payerUserId: null,
    });
    expect(again.orderId).toBe(sale.orderId);
    const orders = await c.adminOrders();
    expect(orders.some((o) => o.id === sale.orderId)).toBe(true);
    expect(
      await code(
        c.sellDayPass({
          idempotencyKey: key(),
          venueId: "dpv_courts",
          validOn: courts.date,
          holderNames: ["Late P."],
          payerUserId: null,
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("scans a pass once", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const venue = (await c.dayPassVenues()).find((v) => v.id === "dpv_pool")!;
    const sale = await c.sellDayPass({
      idempotencyKey: key(),
      venueId: venue.id,
      validOn: venue.date,
      holderNames: ["Sam K.", "Lea K."],
      payerUserId: "usr_sara",
    });
    const used = await c.redeemDayPass({ idempotencyKey: key(), passId: sale.passes[0]!.id });
    expect(used.status).toBe("used");
    expect(await code(c.redeemDayPass({ idempotencyKey: key(), passId: sale.passes[0]!.id }))).toBe(
      "failed_precondition",
    );
    expect((await c.dayPasses()).filter((p) => p.orderId === sale.orderId)).toHaveLength(2);
  });
});

describe("approvals inbox", () => {
  it("aggregates every module's pending decisions for the owner", async () => {
    const c = await as(client(), "reem@elite.academy");
    const inbox = await c.approvals();
    const kinds = new Set(inbox.rows.map((r) => r.kind));
    for (const k of ["refund", "transfer", "document", "playing_up", "discount", "leave"] as const)
      expect([k, kinds.has(k)]).toEqual([k, true]);
    expect(inbox.counts.total).toBe(inbox.rows.length);
    expect(inbox.hiddenKinds).toEqual([]);
    expect(inbox.rows[0]!.priority).toBe("high");
  });

  it("lets the desk see the queue but decide only what its role owns", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const inbox = await c.approvals();
    const refund = inbox.rows.find((r) => r.kind === "refund")!;
    expect(refund.can.decide).toBe(false);
    const doc = inbox.rows.find((r) => r.kind === "document")!;
    expect(doc.can.decide).toBe(true);
    const res = await c.decideApprovals({
      idempotencyKey: key(),
      approvalIds: [refund.id, doc.id],
      approve: true,
    });
    expect(res.ok).toEqual([doc.id]);
    expect(res.failed[0]?.id).toBe(refund.id);
    // Verified through M2: the document leaves the queue.
    expect((await c.approvals()).rows.some((r) => r.id === doc.id)).toBe(false);
  });

  it("decides through the owning module — refunds, transfers, playing up", async () => {
    const c = await as(client(), "reem@elite.academy");
    const rows = (await c.approvals()).rows;
    const refund = rows.find((r) => r.kind === "refund" && r.can.decide)!;
    const transfer = rows.find((r) => r.kind === "transfer" && r.can.decide)!;
    const playUp = rows.find((r) => r.kind === "playing_up")!;

    const noNote = await c.decideApprovals({
      idempotencyKey: key(),
      approvalIds: [transfer.id],
      approve: false,
    });
    expect(noNote.failed[0]?.message).toMatch(/why/i);

    const res = await c.decideApprovals({
      idempotencyKey: key(),
      approvalIds: [refund.id, playUp.id],
      approve: true,
    });
    expect(res.failed).toEqual([]);
    const rej = await c.decideApprovals({
      idempotencyKey: key(),
      approvalIds: [transfer.id],
      approve: false,
      note: "Squad is full this term",
    });
    expect(rej.ok).toEqual([transfer.id]);

    expect((await c.adminRefunds()).find((r) => r.id === refund.sourceId)?.status).toBe(
      "processed",
    );
    expect((await c.adminTransfers()).find((t) => t.id === transfer.sourceId)?.status).toBe(
      "rejected",
    );
    const req = c.world.enrollments.find(
      (e) =>
        e.athleteId === playUp.athlete!.id && e.endedOn === null && e.startedOn >= "2026-09-23",
    );
    expect(req).toBeDefined();
    const left = (await c.approvals()).rows.map((r) => r.id);
    expect(left).not.toContain(refund.id);
    expect(left).not.toContain(playUp.id);
  });

  it("is closed to families and coaches", async () => {
    const c = await as(client(), "sara@elite.academy");
    expect(await code(c.approvals())).toBe("permission_denied");
    await as(c, "omar@elite.academy");
    expect(await code(c.approvals())).toBe("permission_denied");
  });
});
