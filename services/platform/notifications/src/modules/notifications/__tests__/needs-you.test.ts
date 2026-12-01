import {
  NEEDS_YOU,
  NEEDS_YOU_KEYS,
  needsYou,
  needsYouDeadline,
  NOTIFICATION_CATEGORIES,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { idem } from "#lib/testing";
import { academyZone } from "../services/core.service";
import { NOTIFICATION_TEMPLATES } from "../functions/templates.function";

/*
 * R1-08 server: "Needs you" is derived from the kind (`NEEDS_YOU`, domain), never stored. The
 * table is typed over every kind in `NotificationPayloads`, so a new kind fails the typecheck
 * until it chooses; these tests keep the table and the template catalogue in step and prove
 * the count, the tab filter and tenant isolation.
 */

describe("the needs-you table", () => {
  it("has an entry for every category and every catalogued kind", () => {
    expect(Object.keys(NEEDS_YOU).sort()).toEqual([...NOTIFICATION_CATEGORIES].sort());
    const missing = NOTIFICATION_TEMPLATES.map((t) => t.key).filter((key) => {
      const [c, k] = key.split(".") as [keyof typeof NEEDS_YOU, string];
      // `digest.daily` is the digest wrapper, never an inbox row of its own.
      return key !== "digest.daily" && !(k in (NEEDS_YOU[c] ?? {}));
    });
    expect(missing).toEqual([]);
  });

  it("classifies the acting kinds as needs-you and news as updates", () => {
    expect(needsYou("staff", "approval_requested")).toBe(true);
    expect(needsYou("payments", "payment_failed")).toBe(true);
    expect(needsYou("documents", "signature_requested")).toBe(true);
    expect(needsYou("announcements", "announcement")).toBe(false);
    expect(needsYou("payments", "payment_received")).toBe(false);
    expect(needsYou("nope", "unknown_kind")).toBe(false);
    expect(NEEDS_YOU_KEYS).toContain("staff.approval_requested");
    expect(NEEDS_YOU_KEYS).not.toContain("announcements.announcement");
  });

  it("reads a deadline from the kind's own field", () => {
    expect(
      needsYouDeadline("announcements", "place_offer", { expiresAt: "2026-12-01T10:00:00.000Z" }),
    ).toBe("2026-12-01T10:00:00.000Z");
    expect(needsYouDeadline("payments", "payment_due", { dueOn: "2026-12-01" })).toBe(
      "2026-12-01T23:59:59.999Z",
    );
    expect(needsYouDeadline("payments", "payment_failed", { dueOn: "2026-12-01" })).toBeNull();
    expect(needsYouDeadline("payments", "payment_due", {})).toBeNull();
  });
});

describe("the needs-you count and tabs", () => {
  let A: World;
  let B: World;

  const emit = (
    w: World,
    kind: string,
    category: string,
    data: Record<string, string | number | boolean | null>,
    k: string,
  ) =>
    notifications.emitIntents(
      {
        intents: [
          {
            category,
            kind,
            dedupeKey: `ny-${k}`,
            recipientUserId: w.family.userID,
            title: `${kind} ${k}`,
            body: "body",
            data,
          },
        ],
      },
      { authData: w.owner },
    );

  beforeAll(async () => {
    A = await makeWorld("nya");
    B = await makeWorld("nyb");
    await emit(
      A,
      "payment_failed",
      "payments",
      { invoiceId: "inv_a", amountMinor: 100, currency: "AED" },
      "a1",
    );
    await emit(
      A,
      "payment_due",
      "payments",
      { invoiceId: "inv_b", amountMinor: 100, currency: "AED", dueOn: "2026-12-01" },
      "a2",
    );
    await emit(A, "announcement", "announcements", { announcementId: "ann_x" }, "a3");
    // Tenant B's items never count in A.
    await emit(
      B,
      "payment_failed",
      "payments",
      { invoiceId: "inv_c", amountMinor: 100, currency: "AED" },
      "b1",
    );
    await emit(
      B,
      "payment_failed",
      "payments",
      { invoiceId: "inv_d", amountMinor: 100, currency: "AED" },
      "b2",
    );
  });

  it("counts only the caller's needs-you items in the active academy", async () => {
    expect((await notifications.notificationCounts({ authData: A.family })).needsYou).toBe(2);
    expect((await notifications.notificationCounts({ authData: B.family })).needsYou).toBe(2);
    const sameUserInB = { ...A.family, tenantID: B.tenantId };
    expect((await notifications.notificationCounts({ authData: sameUserInB })).needsYou).toBe(0);
    // Another person in the same academy has none of A.family's items.
    expect((await notifications.notificationCounts({ authData: A.owner })).needsYou).toBe(0);
  });

  it("marks each item and gives a deadline where the kind has one", async () => {
    const inbox = await notifications.notifications({}, { authData: A.family });
    const by = (kind: string) => inbox.items.find((n) => n.kind === kind)!;
    // The deadline is the end of the due day in the academy's own zone (FU-NR04-1), never UTC's.
    const zone = await academyZone(A.tenantId);
    expect(by("payment_failed")).toMatchObject({ needsYou: true, deadline: null });
    expect(by("payment_due")).toMatchObject({
      needsYou: true,
      deadline: needsYouDeadline("payments", "payment_due", { dueOn: "2026-12-01" }, zone),
    });
    expect(by("announcement")).toMatchObject({ needsYou: false, deadline: null });
    expect(inbox.counts.needsYou).toBe(2);
  });

  it("the tabs split the list; a bad tab is refused", async () => {
    const needs = await notifications.notifications({ tab: "needs-you" }, { authData: A.family });
    expect(needs.items.map((n) => n.kind).sort()).toEqual(["payment_due", "payment_failed"]);
    const updates = await notifications.notifications({ tab: "updates" }, { authData: A.family });
    expect(updates.items.map((n) => n.kind)).toEqual(["announcement"]);
    await expect(
      notifications.notifications({ tab: "bogus" }, { authData: A.family }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("archiving a needs-you item takes it off the count", async () => {
    const needs = await notifications.notifications({ tab: "needs-you" }, { authData: A.family });
    await notifications.markNotifications(
      { idempotencyKey: idem(), ids: [needs.items[0]!.id], action: "archive" },
      { authData: A.family },
    );
    expect((await notifications.notificationCounts({ authData: A.family })).needsYou).toBe(1);
  });
});
