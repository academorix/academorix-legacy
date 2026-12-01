import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { preferenceOf } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { fakeEmail } from "../../providers/functions/fake-email.function";
import { onGuardianLinks } from "../listeners/subscriptions.listener";
import {
  onAward,
  onCoachNoteShared,
  onFileQuarantined,
  onReportDigest,
  onWearableConnection,
  onWeeklyDigest,
} from "../listeners/wiring.listener";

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

  it("a shared coach note reaches the athlete's guardians once, with a ≤ 90-char preview", async () => {
    const noteId = newPublicId("coachNote");
    const msg = {
      version: 1 as const,
      dedupeKey: `coach-note-shared:${noteId}:1`,
      tenantId: W.tenantId,
      noteId,
      athleteId: W.athleteId,
      authorName: "Lina Coach",
      preview: "Great first touch today — keep working on the weaker foot at home…",
      occurredAt: new Date().toISOString(),
    };
    await onCoachNoteShared(msg);
    await onCoachNoteShared(msg); // redelivery
    const mine = (await progress()).filter((n) => n.kind === "note_shared");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.title).toBe("A note from Lina Coach");
    expect(mine[0]!.body.length).toBeLessThanOrEqual(90);
    expect(mine[0]!.deepLink?.mobile).toBe(`/players/${W.athleteId}`);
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

  it("a report digest is academy mail (ACA-2163: sender class pinned)", async () => {
    const fake = fakeEmail();
    try {
      await onReportDigest({
        version: 1 as const,
        dedupeKey: newPublicId("event"),
        tenantId: W.tenantId,
        scheduleId: "rsc_y",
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
      });
      expect(fake.sent()).toHaveLength(1);
      expect(fake.sent()[0]!.sender).toBe("academy");
    } finally {
      fake.restore();
    }
  });
});

describe("weekly digest (spec 057 V.42)", () => {
  const weekly = (userId: string) => ({
    version: 1 as const,
    dedupeKey: newPublicId("event"),
    tenantId: W.tenantId,
    audience: "family" as const,
    recipient: { userId, name: "Sara Family", email: "family@example.test" },
    title: "Your week ahead",
    scopeLabel: "Your family",
    periodLabel: "Week of 2026-10-25",
    highlights: [{ label: "Sessions next week", value: "2", tone: null }],
    preview: { columns: ["When", "Session", "Who"], rows: [["Tue 27 Oct, 17:00", "U10", "Omar"]] },
    totalRows: 1,
    url: "https://academorix.app/notifications",
    occurredAt: new Date().toISOString(),
  });

  it("goes out once, in the digest frame (skipped: no provider key in tests)", async () => {
    const m = weekly(W.family.userID);
    expect(await onWeeklyDigest(m)).toMatchObject({ status: "skipped" });
    expect(await onWeeklyDigest(m)).toBeNull();
  });

  it("is academy mail (ACA-2163: sender class pinned)", async () => {
    const fake = fakeEmail();
    try {
      await onWeeklyDigest(weekly(W.family.userID));
      expect(fake.sent()).toHaveLength(1);
      expect(fake.sent()[0]!.sender).toBe("academy");
    } finally {
      fake.restore();
    }
  });

  it("is not sent to a member who turned announcement e-mails off", async () => {
    const userId = newPublicId("user");
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now())`,
        [
          fromPublicId("user", userId),
          JSON.stringify({ matrix: { announcements: { email: false } } }),
        ],
      ),
    );
    const m = weekly(userId);
    expect(await onWeeklyDigest(m)).toBeNull();
    const rows = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(`SELECT 1 FROM digest_sends WHERE dedupe_key = ?`, [m.dedupeKey]),
    );
    expect(rows).toHaveLength(0);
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
