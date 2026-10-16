import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../money/commerce/test-world";
import { preferenceOf } from "./core";
import { getOrm } from "./orm";
import { onAbsences, onGuardianLinks, onOffers, onRefunds, onWallet } from "./subscriptions";
import {
  onAward,
  onCardUpdated,
  onFileQuarantined,
  onFixtureChanged,
  onReportDigest,
  onWearableConnection,
} from "./wiring";

let W: World;
beforeAll(async () => {
  W = await makeWorld("ntw");
  await onGuardianLinks({
    version: 1,
    dedupeKey: "gl-w",
    tenantId: W.tenantId,
    athleteId: W.athleteId,
    userId: W.family.userID,
    kind: "linked",
    childCount: 1,
    occurredAt: new Date().toISOString(),
  });
});

const progress = async () =>
  (await notifications.notifications({ category: "progress" }, { authData: W.family })).items;

describe("notifications ← wearables / development / reports", () => {
  it("a Footbar link that needs reconnecting tells whoever connected it, once; `connected` is silent", async () => {
    const base = {
      version: 1 as const,
      tenantId: W.tenantId,
      connectionId: newPublicId("event"),
      athleteId: W.athleteId,
      provider: "footbar" as const,
      reason: "invalid_grant",
      notifyUserIds: [W.family.userID],
      occurredAt: new Date().toISOString(),
    };
    await onWearableConnection({ ...base, dedupeKey: "wc-0", kind: "connected" });
    await onWearableConnection({ ...base, dedupeKey: "wc-1", kind: "needs_reconnect" });
    await onWearableConnection({ ...base, dedupeKey: "wc-1", kind: "needs_reconnect" }); // redelivery
    const mine = (await progress()).filter((n) => n.kind === "wearable_reconnect");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.title).toBe("Reconnect Footbar");
  });

  it("an issued award reaches the athlete's guardians; a revoke doesn't", async () => {
    const awardId = newPublicId("event");
    const msg = {
      version: 1 as const,
      dedupeKey: `award:${awardId}`,
      tenantId: W.tenantId,
      kind: "issued" as const,
      awardId,
      athleteId: W.athleteId,
      templateName: "Player of the month",
      level: "gold",
      occurredAt: new Date().toISOString(),
    };
    await onAward(msg);
    await onAward(msg);
    await onAward({ ...msg, kind: "revoked", dedupeKey: "rev" });
    const mine = (await progress()).filter((n) => n.kind === "award_issued");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.deepLink?.mobile).toBe(`/players/${W.athleteId}`);
  });

  it("a saved assessment tells the guardians once; an update that changed nothing is silent", async () => {
    const assessmentId = newPublicId("event");
    const msg = {
      version: 1 as const,
      dedupeKey: `card:${assessmentId}`,
      tenantId: W.tenantId,
      enrollmentId: newPublicId("enrollment"),
      athleteId: W.athleteId,
      teamId: newPublicId("team"),
      sportKey: "football",
      seasonId: null,
      values: { pace: 70 },
      changed: ["pace"],
      evolvedTo: "silver",
      assessmentId,
      occurredAt: new Date().toISOString(),
    };
    await onCardUpdated(msg);
    await onCardUpdated(msg); // redelivery
    await onCardUpdated({
      ...msg,
      assessmentId: newPublicId("event"),
      changed: [],
      evolvedTo: null,
    });
    const mine = (await progress()).filter((n) => n.kind === "assessment_published");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.title).toBe("New assessment — moved up to silver");
    expect(mine[0]!.deepLink?.mobile).toBe(`/players/${W.athleteId}`);
    expect(JSON.stringify(mine[0])).not.toContain("pace");
  });

  it("a match result reaches the resolved guardians once and opens the match event; other kinds are silent", async () => {
    const fixtureId = newPublicId("event");
    const eventId = newPublicId("event");
    const msg = {
      version: 1 as const,
      dedupeKey: `result:${fixtureId}:2`,
      tenantId: W.tenantId,
      kind: "result" as const,
      fixtureId,
      competitionId: newPublicId("event"),
      competitionName: "Dubai Junior League U10",
      teamId: newPublicId("team"),
      scopePath: "t",
      eventId,
      title: "vs Al Wasl Juniors · Dubai Junior League U10",
      opponent: "Al Wasl Juniors",
      homeAway: "home" as const,
      startsAt: new Date().toISOString(),
      endsAt: new Date().toISOString(),
      venue: "Pitch 1",
      status: "completed" as const,
      result: { ours: 3, theirs: 1, outcome: "win" },
      recipientUserIds: [W.family.userID, W.family.userID],
      occurredAt: new Date().toISOString(),
    };
    await onFixtureChanged(msg);
    await onFixtureChanged(msg); // redelivery
    await onFixtureChanged({ ...msg, dedupeKey: "moved", kind: "moved", result: null });
    await onFixtureChanged({ ...msg, dedupeKey: "no-one", recipientUserIds: undefined });
    const mine = (
      await notifications.notifications({ category: "schedule" }, { authData: W.family })
    ).items.filter((n) => n.kind === "fixture_result");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.body).toBe("Won 3–1.");
    expect(mine[0]!.deepLink?.mobile).toBe(`/events/${eventId}`);
  });

  it("a quarantined upload tells each recipient once (account, mandatory), without the file name", async () => {
    const fileId = newPublicId("file");
    const msg = {
      version: 1 as const,
      dedupeKey: `file-quarantined:${fileId}`,
      tenantId: W.tenantId,
      fileId,
      purpose: "document",
      verdict: "infected" as const,
      uploadedBy: W.family.userID,
      recipientUserIds: [W.family.userID, W.family.userID],
      occurredAt: new Date().toISOString(),
    };
    await onFileQuarantined(msg);
    await onFileQuarantined(msg); // redelivery
    const mine = (
      await notifications.notifications({ category: "account" }, { authData: W.family })
    ).items.filter((n) => n.kind === "file_quarantined");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.title).toBe("An upload was blocked");
    expect(mine[0]!.deepLink?.mobile).toBe("/notifications");
  });

  it("a report digest renders the report-digest e-mail once per dedupe key (skipped: no provider key in tests)", async () => {
    const msg = {
      version: 1 as const,
      dedupeKey: newPublicId("event"),
      tenantId: W.tenantId,
      scheduleId: "rsc_x",
      recipient: { userId: W.owner.userID, name: "Olivia Owner", email: "owner@example.test" },
      reportTitle: "Attendance",
      scopeLabel: "Whole academy",
      periodLabel: "Last 4 weeks",
      highlights: [{ label: "Rate", value: "91%", tone: null }],
      preview: { columns: ["Team", "Rate"], rows: [["U10", "91%"]] },
      totalRows: 1,
      reportUrl: "https://academorix.app/reports/attendance",
      csv: null,
      occurredAt: new Date().toISOString(),
    };
    expect(await onReportDigest(msg)).toMatchObject({ status: "skipped" });
    expect(await onReportDigest(msg)).toBeNull();
    const rows = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ status: string }[]>(`SELECT status FROM digest_sends WHERE dedupe_key = ?`, [
        msg.dedupeKey,
      ]),
    );
    expect(rows).toEqual([{ status: "skipped" }]);
  });
});

describe("notifications ← commerce / attendance / people (payments, absences, offers)", () => {
  const kindsOf = async (category: string, who: World["family"], kind: string) =>
    (await notifications.notifications({ category }, { authData: who })).items.filter(
      (n) => n.kind === kind,
    );
  const money = (amountMinor: number) => ({ amountMinor, currency: "AED" });

  it("a refund tells the payer once per stage; a `resolved` settlement is silent", async () => {
    const refundId = newPublicId("event");
    const base = {
      version: 1 as const,
      tenantId: W.tenantId,
      refundId,
      orderId: null,
      invoiceId: null,
      payerUserId: W.family.userID,
      amount: money(5_000),
      destination: "card" as const,
      occurredAt: new Date().toISOString(),
    };
    await onRefunds({ ...base, dedupeKey: `${refundId}:requested`, kind: "requested" });
    await onRefunds({ ...base, dedupeKey: `${refundId}:requested`, kind: "requested" }); // redelivery
    await onRefunds({ ...base, dedupeKey: `${refundId}:processed`, kind: "processed" });
    await onRefunds({ ...base, dedupeKey: `${refundId}:failed`, kind: "failed" });
    await onRefunds({ ...base, dedupeKey: `${refundId}:resolved`, kind: "resolved" });
    const mine = (
      await notifications.notifications({ category: "payments" }, { authData: W.family })
    ).items.filter((n) => n.data.refundId === refundId);
    expect(mine.map((n) => n.kind).sort()).toEqual([
      "refund_decided",
      "refund_failed",
      "refund_requested",
    ]);
    expect(mine.find((n) => n.kind === "refund_decided")).toMatchObject({ title: "Refund issued" });
    expect(mine.find((n) => n.kind === "refund_failed")?.title).toBe("Refund didn't go through");
    // another family sees none of it
    expect(
      (
        await notifications.notifications({ category: "payments" }, { authData: W.family2 })
      ).items.filter((n) => n.data.refundId === refundId),
    ).toHaveLength(0);
  });

  it("a rejected refund reads as declined; a wallet credit tells the payer, but not when it came from a refund", async () => {
    const refundId = newPublicId("event");
    await onRefunds({
      version: 1,
      dedupeKey: `${refundId}:rejected`,
      tenantId: W.tenantId,
      kind: "rejected",
      refundId,
      orderId: null,
      invoiceId: null,
      payerUserId: W.family.userID,
      amount: money(1_000),
      destination: "wallet",
      occurredAt: new Date().toISOString(),
    });
    const declined = (await kindsOf("payments", W.family, "refund_decided")).find(
      (n) => n.data.refundId === refundId,
    );
    expect(declined).toMatchObject({ title: "Refund request declined" });
    expect(declined?.data.approved).toBe(false);

    const grantId = newPublicId("event");
    const credit = (source: string, key: string) => ({
      version: 1 as const,
      dedupeKey: key,
      tenantId: W.tenantId,
      grantId,
      payerUserId: W.family.userID,
      amount: money(2_500),
      source,
      reason: "Goodwill credit",
      expiresOn: "2027-01-31",
      occurredAt: new Date().toISOString(),
    });
    await onWallet(credit("manual", `${grantId}:manual`));
    await onWallet(credit("manual", `${grantId}:manual`)); // redelivery
    await onWallet(credit("refund", `${grantId}:refund`));
    const added = (await kindsOf("payments", W.family, "wallet_credit_added")).filter(
      (n) => n.data.grantId === grantId,
    );
    expect(added).toHaveLength(1);
    expect(added[0]!.body).toBe("Goodwill credit. Use it by 2027-01-31.");
  });

  it("an absent child's guardians hear once per register; present athletes' guardians do not", async () => {
    const eventId = newPublicId("event");
    const msg = {
      version: 1 as const,
      dedupeKey: `att:${eventId}`,
      tenantId: W.tenantId,
      eventId,
      teamId: newPublicId("team"),
      scopePath: W.dubai.path,
      state: "submitted" as const,
      counts: { present: 0, late: 0, absent: 1, excused: 0 },
      absentAthleteIds: [W.athleteId],
      occurredAt: new Date().toISOString(),
    };
    await onAbsences(msg);
    await onAbsences(msg); // redelivery
    await onAbsences({
      ...msg,
      dedupeKey: "att-none",
      eventId: newPublicId("event"),
      absentAthleteIds: [],
    });
    const found = (await kindsOf("attendance", W.family, "marked_absent")).filter(
      (n) => n.data.eventId === eventId,
    );
    expect(found).toHaveLength(1);
    expect(found[0]!.title).toBe("Marked absent");
  });

  it("a place offer is announced when sent, extended, expired or withdrawn; an answer is silent", async () => {
    const offerId = newPublicId("event");
    const offer = (
      kind: "sent" | "extended" | "expired" | "withdrawn" | "accepted" | "declined",
    ) => ({
      version: 1 as const,
      dedupeKey: `${offerId}:${kind}`,
      tenantId: W.tenantId,
      offerId,
      kind,
      teamId: newPublicId("team"),
      teamName: "U10 Boys",
      guardianUserId: W.family.userID,
      childFirstName: "Sam",
      expiresAt: "2026-11-20T12:00:00Z",
      occurredAt: new Date().toISOString(),
    });
    for (const k of ["sent", "sent", "expired", "withdrawn", "accepted", "declined"] as const)
      await onOffers(offer(k));
    const mine = (await kindsOf("announcements", W.family, "place_offer")).filter(
      (n) => n.data.offerId === offerId,
    );
    expect(mine.map((n) => n.title).sort()).toEqual([
      "A place for Sam in U10 Boys",
      "The offer for Sam has expired",
      "The offer for Sam was withdrawn",
    ]);
    expect(mine.find((n) => n.title.startsWith("A place"))?.body).toBe(
      "Accept by 2026-11-20 to keep the place.",
    );
  });
});

describe("documents category on stored preferences", () => {
  it("a preference saved before the documents category existed gets its defaults", async () => {
    const userId = newPublicId("user");
    const p = await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      await em.execute(
        `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now())`,
        [fromPublicId("user", userId), JSON.stringify({ matrix: { payments: { email: false } } })],
      );
      return preferenceOf(em, userId);
    });
    expect(p.matrix.payments.email).toBe(false);
    expect(p.matrix.documents).toMatchObject({ in_app: true, push: true, email: true });
    expect(p.mode.documents).toBeDefined();
  });
});
