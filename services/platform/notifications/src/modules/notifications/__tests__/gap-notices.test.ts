import { newPublicId } from "@academorix/db";
import { bookingIntents } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { CommerceNoticeV1 } from "../../../../../../academorix/money/commerce/src/infra/topics";
import type { PrivateBookingChangedV1 } from "../../../../../../academorix/operations/scheduling/src/infra/topics";
import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { recordChanged } from "../../../../../live/src/infra/topics";
import type {
  AccountNoticeV1,
  TenantErasureRequestedV1,
} from "../../../../../identity/tenancy/src/infra/topics";
import { accountNoticeIntents, closureIntents } from "../listeners/account-notices.listener";
import { eventNoticeOf, deliverIntent } from "../services/core.service";
import { commerceNoticeIntents } from "../listeners/money-notices.listener";
import { privateBookingIntents } from "../listeners/scheduling-notices.listener";

/*
 * Notification gaps audit, second pass: who is told what, on which channel, once, and never across
 * academies. The pure rules sit in the domain package (gap-intents.test.ts); this file covers the
 * service layer that resolves recipients and delivers.
 */

let W: World;
let X: World;
beforeAll(async () => {
  W = await makeWorld("ntgp");
  X = await makeWorld("ntgx");
});

const AT = "2026-11-11T10:00:00.000Z";
const owner = () => newPublicId("user");

const accountNotice = (over: Partial<AccountNoticeV1> = {}): AccountNoticeV1 => ({
  version: 1,
  dedupeKey: "trial-ended:ten_1",
  tenantId: W.tenantId,
  audience: "billing",
  kind: "trial_ended",
  recipientUserIds: [],
  occurredAt: AT,
  ...over,
});

const decisionOf = (r: Awaited<ReturnType<typeof deliverIntent>>, channel: string) =>
  r.decisions.find((d) => d.channel === channel)!;

describe("account notices (trial ended, failed payment, operator actions)", () => {
  it("one intent per distinct recipient, with a stable key per occurrence", () => {
    const [u1, u2] = [owner(), owner()];
    const intents = accountNoticeIntents(accountNotice({ recipientUserIds: [u1, u2, u1] }));
    expect(intents.map((i) => i.recipientUserId).sort()).toEqual([u1, u2].sort());
    expect(accountNoticeIntents(accountNotice({ recipientUserIds: [u1] }))[0]!.dedupeKey).toBe(
      intents.find((i) => i.recipientUserId === u1)!.dedupeKey,
    );
    for (const kind of [
      "trial_extended",
      "plan_changed",
      "credit_applied",
      "went_live",
      "founding_first_charge",
    ] as const)
      expect(
        accountNoticeIntents(
          accountNotice({ kind, dedupeKey: `operator:${kind}:1`, recipientUserIds: [u1] }),
        )[0]!.kind,
      ).toBe("operator_action");
  });

  it("ACA-2135: the founding notice asks for a card and names the date and the list price, by email too", () => {
    const u = owner();
    const [intent] = accountNoticeIntents(
      accountNotice({
        kind: "founding_first_charge",
        dedupeKey: "founding-first-charge:ten_1:2027-12-14T00:00:00.000Z",
        plan: "pro",
        trialEndsAt: "2027-12-14T00:00:00.000Z",
        amountMinor: 44_900,
        currency: "AED",
        recipientUserIds: [u],
      }),
    );
    expect(intent!.title).toBe("Add a card before your founding free months end");
    expect(intent!.body).toContain("2027-12-14");
    expect(intent!.body).toContain("add a card in billing");
    expect(intent!.body).toContain("Nothing is charged before it");
    expect(
      eventNoticeOf(
        "account.operator_action",
        { action: "founding_first_charge", trialEndsAt: "2027-12-14T00:00:00.000Z" },
        "en",
      ),
    ).toMatchObject({ kind: "founding_first_charge", path: "/settings/billing", mandatory: true });
  });

  it("is delivered in-app and by email, once, and an academy never hears another's", async () => {
    const u = owner();
    const [intent] = accountNoticeIntents(accountNotice({ recipientUserIds: [u] }));
    const first = await deliverIntent(W.tenantId, intent!);
    expect(first.duplicate).toBe(false);
    expect(decisionOf(first, "in_app").action).toBe("send");
    expect(decisionOf(first, "email").action).not.toBe("skip");
    expect(decisionOf(first, "push").action).toBe("skip");
    expect((await deliverIntent(W.tenantId, intent!)).duplicate).toBe(true);
    // The same user id in another academy is a separate inbox row.
    expect((await deliverIntent(X.tenantId, intent!)).duplicate).toBe(false);
  });

  it("tells the recipient's own open apps at once: one member-targeted notice, ids only", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    try {
      const u = owner();
      const [intent] = accountNoticeIntents(
        accountNotice({ dedupeKey: "trial-ended:live", recipientUserIds: [u] }),
      );
      const first = await deliverIntent(W.tenantId, intent!);
      // This member's notices only: in the full suite other files deliver to other people while
      // this test runs, and their inbox updates are published through the same topic.
      const mine = () =>
        spy.mock.calls
          .map((c) => c[0])
          .filter((e) => e.resource === "notification" && e.userId === u);
      expect(mine()).toHaveLength(1);
      expect(mine()[0]).toMatchObject({
        version: 1,
        tenantId: W.tenantId,
        // Only this member's connections hear it; the scope is a placeholder.
        userId: u,
        scopePath: "member",
        resource: "notification",
        id: first.notificationId,
        op: "create",
      });
      // Ids and a time, nothing else: no title, body, kind or category.
      expect(Object.keys(mine()[0]!).sort()).toEqual(
        ["at", "id", "op", "resource", "scopePath", "tenantId", "userId", "version"].sort(),
      );
      expect(JSON.stringify(mine()[0])).not.toContain(intent!.title);
      // A duplicate adds no inbox row, so nothing is announced again.
      expect((await deliverIntent(W.tenantId, intent!)).duplicate).toBe(true);
      expect(mine()).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("a failed live publish never fails the delivery", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockRejectedValue(new Error("bus down"));
    try {
      const [intent] = accountNoticeIntents(
        accountNotice({ dedupeKey: "trial-ended:live-down", recipientUserIds: [owner()] }),
      );
      const r = await deliverIntent(W.tenantId, intent!);
      expect(r.duplicate).toBe(false);
      expect(decisionOf(r, "in_app").action).toBe("send");
    } finally {
      spy.mockRestore();
    }
  });

  it("maps each account kind to one plain email with only system values", () => {
    expect(eventNoticeOf("account.trial_ended", {}, "en")).toMatchObject({
      kind: "trial_ended",
      detail: null,
    });
    expect(
      eventNoticeOf("account.operator_action", { action: "plan_changed", plan: "growth" }, "en"),
    ).toMatchObject({ kind: "plan_changed", detail: "growth" });
    expect(
      eventNoticeOf("account.role_changed", { change: "revoked", role: "head_coach" }, "en"),
    ).toMatchObject({ kind: "role_revoked", detail: "head coach" });
    expect(eventNoticeOf("payments.invoice_voided", {}, "en").kind).toBe("invoice_voided");
  });
});

describe("closure notices", () => {
  const closing = (kind: TenantErasureRequestedV1["kind"]): TenantErasureRequestedV1 => ({
    version: 1,
    dedupeKey: `erasure:${W.tenantId}:${AT}:${kind}`,
    tenantId: W.tenantId,
    kind,
    source: "owner",
    eraseAfter: kind === "requested" ? "2026-12-11T10:00:00.000Z" : null,
    occurredAt: AT,
  });

  it("tells owners and admins when it starts and when it is cancelled, not when it is due", () => {
    const [a, b] = [owner(), owner()];
    expect(closureIntents(closing("requested"), [a, b, a])).toHaveLength(2);
    expect(closureIntents(closing("cancelled"), [a])[0]!.data).toMatchObject({
      change: "cancelled",
    });
    expect(closureIntents(closing("due"), [a])).toEqual([]);
  });
});

describe("commerce notices", () => {
  const notice = (over: Partial<CommerceNoticeV1>): CommerceNoticeV1 => ({
    version: 1,
    dedupeKey: "k",
    tenantId: W.tenantId,
    kind: "plan_cancelled",
    payerUserId: null,
    athleteId: null,
    refId: "pln_1",
    scopePath: "root",
    occurredAt: AT,
    ...over,
  });

  it("a dispute goes to finance staff with the deadline; a plan or pause goes to the payer", () => {
    const [payer, finance] = [owner(), owner()];
    const dispute = commerceNoticeIntents(
      notice({
        kind: "dispute_opened",
        refId: "dsp_1",
        amountMinor: 5000,
        currency: "AED",
        dueBy: "2026-11-20T00:00:00.000Z",
      }),
      [finance],
    );
    expect(dispute.map((i) => i.recipientUserId)).toEqual([finance]);
    expect(dispute[0]!.body).toContain("2026-11-20");
    expect(
      commerceNoticeIntents(notice({ payerUserId: payer }), [finance])[0]!.recipientUserId,
    ).toBe(payer);
    expect(
      commerceNoticeIntents(
        notice({
          kind: "membership_paused",
          payerUserId: payer,
          from: "2026-11-15",
          until: "2026-11-29",
        }),
        [finance],
      ).map((i) => i.recipientUserId),
    ).toEqual([payer]);
    // No payer to tell: nobody is told.
    expect(commerceNoticeIntents(notice({}), [finance])).toEqual([]);
  });

  it("never names the reason of a pause (an injury pause reads like any other)", () => {
    const [i] = commerceNoticeIntents(
      notice({
        kind: "membership_paused",
        payerUserId: owner(),
        from: "2026-11-15",
        until: "2026-11-29",
      }),
      [],
    );
    expect(i!.body + i!.title).not.toMatch(/injur|medical|physio/i);
  });

  it("an order or return update goes to the payer only, in-app + push, never the item (NL6)", async () => {
    const [payer, finance] = [owner(), owner()];
    const [order] = commerceNoticeIntents(
      notice({
        kind: "order_updated",
        payerUserId: payer,
        refId: "ord_1",
        status: "fulfilled",
        orderNumber: "ORD-0042",
      }),
      [finance],
    );
    expect(order).toMatchObject({
      recipientUserId: payer,
      kind: "order_updated",
      channels: ["in_app", "push"],
      data: { orderId: "ord_1", status: "fulfilled" },
    });
    expect(order!.title).toContain("ORD-0042");
    const [ret] = commerceNoticeIntents(
      notice({
        kind: "return_updated",
        payerUserId: payer,
        refId: "ret_1",
        orderId: "ord_1",
        status: "approved",
        orderNumber: "ORD-0042",
      }),
      [finance],
    );
    expect(ret).toMatchObject({
      recipientUserId: payer,
      kind: "return_updated",
      channels: ["in_app", "push"],
      data: { returnId: "ret_1", orderId: "ord_1", status: "approved" },
    });
    expect(ret!.body).toBe("Your return for order ORD-0042 is approved.");
    // A status nobody is told about (paid, refunded) and a return without its order: silent.
    for (const m of [
      notice({ kind: "order_updated", payerUserId: payer, status: "pending_payment" }),
      notice({ kind: "return_updated", payerUserId: payer, status: "refunded", orderId: "ord_1" }),
      notice({ kind: "return_updated", payerUserId: payer, status: "approved" }),
    ])
      expect(commerceNoticeIntents(m, [finance])).toEqual([]);
    const r = await deliverIntent(W.tenantId, order!);
    expect(decisionOf(r, "in_app").action).toBe("send");
    expect(decisionOf(r, "email").action).toBe("skip");
  });
});

describe("private sessions and bookings", () => {
  const change = (over: Partial<PrivateBookingChangedV1>): PrivateBookingChangedV1 => ({
    version: 1,
    dedupeKey: "private-booking.booked:pvb_1",
    tenantId: W.tenantId,
    bookingId: "pvb_1",
    scopePath: "root",
    staffId: "stf_1",
    athleteIds: ["ath_1"],
    kind: "booked",
    startsAt: AT,
    endsAt: AT,
    lateCancel: false,
    ordersKept: true,
    orderRefs: [],
    actorUserId: "usr_actor",
    occurredAt: AT,
    ...over,
  });

  it("tells the guardian and the coach, never the person who did it", () => {
    const [guardian, coach] = [owner(), owner()];
    const intents = privateBookingIntents(
      change({ actorUserId: guardian }),
      [guardian, owner()],
      [coach],
    );
    expect(intents.map((i) => i.recipientUserId)).not.toContain(guardian);
    expect(intents.some((i) => i.recipientUserId === coach)).toBe(true);
    for (const i of intents) expect(i.channels).toEqual(["in_app", "push"]);
  });

  it("maps every scheduling event kind to a change", () => {
    for (const kind of ["requested", "proposed", "booked", "cancelled", "no_show"] as const)
      expect(privateBookingIntents(change({ kind }), [owner()], [])).toHaveLength(1);
  });

  it("a booking notice is never an email (family door: setup-mode hold is covered by family-email.test.ts)", async () => {
    const u = owner();
    const [intent] = bookingIntents({
      kind: "confirmed",
      bookingId: "bk_1",
      dedupeKey: "session-booking.booked:bk_1",
      eventId: "evt_1",
      title: "U10 training",
      startsAt: AT,
      // A real athlete id: the inbox row stores it as a uuid.
      athleteId: newPublicId("athlete"),
      guardianUserIds: [u],
      at: AT,
    });
    const r = await deliverIntent(W.tenantId, intent!);
    expect(decisionOf(r, "in_app").action).toBe("send");
    expect(decisionOf(r, "email").action).toBe("skip");
  });
});
