import {
  MASK,
  projectAccessLog,
  redactEvent,
  REVEAL_NONE,
  verifyChain,
  viewAsEvent,
} from "@academorix/audit";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const signedIn = async (email: string, now = NOW) => {
  const c = createFixtureClient({ latencyMs: 0, now });
  await c.signIn({ email });
  return c;
};

describe("audit log (fixtures)", () => {
  it("records athlete writes with a diff, the session's actor and the idempotency key", async () => {
    const c = await signedIn("reem@elite.academy");
    const k = key();
    await c.updateAthlete({
      idempotencyKey: k,
      athleteId: "ath_adam",
      patch: { firstName: "Adem" },
    });
    await c.updateAthlete({
      idempotencyKey: k,
      athleteId: "ath_adam",
      patch: { firstName: "Adem" },
    }); // replay
    const page = await c.auditLog({ action: "athlete.updated" });
    const mine = page.items.filter((e) => e.idempotencyKey === k);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      actor: { userId: "usr_reem", role: "owner" },
      target: { type: "athlete", id: "ath_adam", athleteId: "ath_adam" },
    });
    expect(mine[0]!.changes).toEqual([
      expect.objectContaining({ field: "firstName", before: "Adam", after: "Adem", masked: false }),
    ]);
    expect(mine[0]!.ipHash).toMatch(/^[0-9a-f]{32}$/);
    expect(page.chain).toMatchObject({ ok: true });
  });

  it("records money, structure, safety and settings writes", async () => {
    const c = await signedIn("reem@elite.academy");
    await c.adjustWallet({
      idempotencyKey: key(),
      payerUserId: "usr_sara",
      amountMinor: 1_000,
      source: "manual_adjustment",
      reason: "Goodwill for the rain-out",
    });
    const s = await c.createSeason({
      idempotencyKey: key(),
      name: "2028/29",
      startsOn: "2028-09-01",
      endsOn: "2029-06-30",
      ageCutoff: "2028-12-31",
    });
    await c.saveScopeSettings({
      idempotencyKey: key(),
      key: "security",
      values: { sessionHours: 4 },
    });
    const actions = (await c.auditLog({ limit: 100 })).items.map((e) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining(["wallet.adjusted", "season.created", "settings.updated"]),
    );
    const wallet = (await c.auditLog({ action: "wallet.adjusted" })).items[0]!;
    expect(wallet.retention).toBe("financial");
    const h = await c.recordHistory("season", s.id);
    expect(h.items.map((e) => e.action)).toEqual(["season.created"]);
  });

  it("masks special-category values for readers without the reveal grant", async () => {
    const guardian = await signedIn("sara@elite.academy");
    const card = await guardian.medicalCard("ath_layla");
    await guardian.updateMedicalCard({
      idempotencyKey: key(),
      athleteId: "ath_layla",
      allergies: [{ name: "Sesame", severity: "severe" as const, action: "EpiPen" }],
      conditions: card.card?.conditions ?? [],
      medications: [],
      emergencyContacts: card.card?.emergencyContacts?.length
        ? card.card.emergencyContacts
        : [{ name: "Sara", relationship: "Mother", phone: "+971500000000" }],
      bloodType: null,
    });
    // Owner holds the demo reveal grant; the event's values come back in full.
    await guardian.signIn({ email: "reem@elite.academy" });
    const owner = (
      await guardian.auditLog({ action: "medical_card.updated", athleteId: "ath_layla" })
    ).items[0]!;
    expect(owner.redacted).toBe(false);
    expect(JSON.stringify(owner.changes)).toContain("Sesame");
    // The raw chain: redact without a grant and the value is gone, the field name stays.
    const masked = redactEvent(viewAsEvent(owner), REVEAL_NONE);
    expect(masked.changes.every((ch) => ch.after === undefined || ch.after === MASK)).toBe(true);
    expect(JSON.stringify(masked)).not.toContain("Sesame");
  });

  it("only owner / admin read the log; front desk is refused, families too", async () => {
    expect(await code((await signedIn("hessa@elite.academy")).auditLog())).toBe(
      "permission_denied",
    );
    expect(await code((await signedIn("sara@elite.academy")).auditLog())).toBe("permission_denied");
    expect(
      await code((await signedIn("hessa@elite.academy")).recordHistory("athlete", "ath_adam")),
    ).toBe("permission_denied");
  });

  it("pages newest first and rejects a forged cursor", async () => {
    const c = await signedIn("reem@elite.academy");
    const p1 = await c.auditLog({ limit: 2 });
    expect(p1.items).toHaveLength(2);
    expect(p1.items[0]!.seq).toBeGreaterThan(p1.items[1]!.seq);
    const p2 = await c.auditLog({ limit: 2, cursor: p1.nextCursor });
    expect(p2.items[0]!.seq).toBeLessThan(p1.items[1]!.seq);
    expect(await code(c.auditLog({ cursor: "x" }))).toBe("invalid_argument");
  });

  it("puts a refund on its order's history via the parent link", async () => {
    const c = await signedIn("reem@elite.academy");
    const order = (await c.adminOrders()).find(
      (o) => ["paid", "fulfilled", "completed"].includes(o.status) && o.pendingRefunds === 0,
    )!;
    const r = await c.issueRefund({
      idempotencyKey: key(),
      orderId: order.id,
      amountMinor: 100,
      destination: "card",
      reason: "goodwill",
      note: "Late kit delivery",
    });
    const h = await c.recordHistory("order", order.id);
    expect(h.items.find((e) => e.action === "refund.issued")).toMatchObject({
      target: { type: "refund", id: r.id, parent: { type: "order", id: order.id } },
      reason: "Late kit delivery",
    });
  });

  it("logs sensitive reads on the chain and projects them into the access log", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    await c.signIn({ email: "omar@elite.academy" });
    const ev = c.world.events.find(
      (e) =>
        e.teamId === "tea_u10" &&
        e.status === "scheduled" &&
        e.startsAt.slice(0, 10) === NOW.toISOString().slice(0, 10) &&
        e.endsAt > NOW.toISOString(),
    )!;
    const inWindow = createFixtureClient({
      latencyMs: 0,
      now: new Date(new Date(ev.startsAt).getTime() + 10 * 60_000),
    });
    await inWindow.signIn({ email: "omar@elite.academy" });
    await inWindow.medicalCard("ath_adam");
    await inWindow.signIn({ email: "reem@elite.academy" });
    const views = (await inWindow.auditLog({ action: "record.viewed" })).items;
    expect(views[0]).toMatchObject({
      actor: { userId: "usr_omar" },
      target: { type: "medical_card", athleteId: "ath_adam" },
    });
    const projected = projectAccessLog(views.map(viewAsEvent));
    expect(projected[0]).toMatchObject({
      actorName: "Omar Haddad",
      resource: "medical_card",
      action: "view",
    });
  });

  it("detects tampering with the stored chain", async () => {
    const c = await signedIn("reem@elite.academy");
    expect((await c.verifyAuditChain()).ok).toBe(true);
    const all = (await c.auditLog({ limit: 100 })).items;
    expect(all.length).toBeGreaterThan(3);
    // A copy of the log verifies link by link; editing one event breaks it there.
    const events = structuredClone(all).reverse().map(viewAsEvent);
    expect(verifyChain(events).ok).toBe(true);
    events[1]!.actor.name = "Nobody";
    expect(verifyChain(events)).toMatchObject({
      ok: false,
      brokenAt: events[1]!.seq,
      reason: "hash_mismatch",
    });
  });
});
