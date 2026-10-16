import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, files } from "~encore/clients";

import { idem } from "../../lib/testing";
import { signStripePayload } from "./stripe";
import { makeWorld, type World } from "./test-world";
import { handleStripeWebhook } from "./webhook";

/*
 * Disputes, resolution cases and payment plans (the contract's `DisputeView` / `CaseView` /
 * `PaymentPlanView`): the endpoints answer the enriched views (payer, numbers, deadline, SLA,
 * next statuses) the http adapter hands straight to the screens. Zero secrets: the webhook secret
 * is generated per run and the card provider is the fake.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`;

async function webhook(type: string, object: Record<string, unknown>) {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    object: "event",
    type,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object },
  });
  return handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
}

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("cmo");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Away kit",
        description: "Shirt + shorts",
        priceMinor: 20_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

const order = () =>
  commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );

describe("disputes", () => {
  it("opens from the webhook, takes evidence, submits, and answers enriched views", async () => {
    const o = await order();
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: W.family },
    );
    const ref = `dp_test_${randomBytes(6).toString("hex")}`;
    expect(
      await webhook("charge.dispute.created", {
        id: ref,
        object: "dispute",
        amount: 21_000,
        currency: "aed",
        reason: "fraudulent",
        payment_intent: paid.paymentIntent!.providerRef,
      }),
    ).toEqual({ status: 200, outcome: "applied" });

    const { disputes } = await commerce.adminDisputes({ authData: W.finance });
    const d = disputes.find((x) => x.providerRef === ref)!;
    expect(d.status).toBe("needs_response");
    expect(d.orderNumber).toBe(o.number);
    expect(d.payer.userId).toBe(W.family.userID);
    expect(d.deadline.urgency).toBe("ok");
    expect(d.recommendedEvidence).toEqual([
      "receipt",
      "customer_communication",
      "attendance_record",
    ]);
    expect(d.submitBlocker).toBe("Add at least one piece of evidence");

    // Submitting without evidence is refused with the blocker's wording.
    await expect(
      commerce.submitDisputeEvidence({ idempotencyKey: idem(), id: d.id }, { authData: W.finance }),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    // A bare label (how evidence was recorded before uploads) is refused: a file or a statement.
    await expect(
      commerce.addDisputeEvidence(
        { idempotencyKey: idem(), id: d.id, kind: "receipt", name: "receipt.pdf" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });

    const key = idem();
    const statement = {
      idempotencyKey: key,
      id: d.id,
      kind: "attendance_record",
      name: "Attendance in September",
      text: "The athlete attended all four booked sessions (2, 9, 16 and 23 September).",
    };
    const withEvidence = await commerce.addDisputeEvidence(statement, { authData: W.finance });
    expect(withEvidence.evidence).toHaveLength(1);
    expect(withEvidence.evidence[0]).toMatchObject({
      kind: "attendance_record",
      fileId: null,
      text: statement.text,
    });
    expect(withEvidence.submitBlocker).toBeNull();
    // Same key → same answer, no second piece of evidence.
    const again = await commerce.addDisputeEvidence(statement, { authData: W.finance });
    expect(again.evidence).toHaveLength(1);

    // A second statement, then taken out again before submitting.
    const extra = await commerce.addDisputeEvidence(
      { idempotencyKey: idem(), id: d.id, kind: "other", name: "Draft note", text: "Draft" },
      { authData: W.finance },
    );
    expect(extra.evidence).toHaveLength(2);
    const removed = await commerce.removeDisputeEvidence(
      { idempotencyKey: idem(), id: d.id, evidenceId: extra.evidence[1]!.id },
      { authData: W.finance },
    );
    expect(removed.evidence.map((e) => e.name)).toEqual(["Attendance in September"]);
    await expect(
      commerce.removeDisputeEvidence(
        { idempotencyKey: idem(), id: d.id, evidenceId: "no-such-item" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    // A file nobody uploaded is not found (only the caller's own uploads attach).
    await expect(
      commerce.addDisputeEvidence(
        {
          idempotencyKey: idem(),
          id: d.id,
          kind: "receipt",
          name: "Receipt",
          fileId: "fil_01m40y81fre6casxn8g4bff7dd",
        },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    const sent = await commerce.submitDisputeEvidence(
      { idempotencyKey: idem(), id: d.id },
      { authData: W.finance },
    );
    expect(sent.status).toBe("under_review");
    expect(sent.submittedAt).not.toBeNull();
    expect(sent.deadline.urgency).toBe("closed");
    // Evidence is frozen once submitted.
    await expect(
      commerce.removeDisputeEvidence(
        { idempotencyKey: idem(), id: d.id, evidenceId: sent.evidence[0]!.id },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    // A dispute under review cannot be conceded.
    const res = await commerce.acceptDisputes(
      { idempotencyKey: idem(), disputeIds: [d.id] },
      { authData: W.finance },
    );
    expect(res.ok).toEqual([]);
    expect(res.failed).toHaveLength(1);

    // The bank decides: Stripe reports the win; a late `under_review` never reopens it.
    expect(
      await webhook("charge.dispute.closed", {
        id: ref,
        object: "dispute",
        status: "won",
        payment_intent: paid.paymentIntent!.providerRef,
      }),
    ).toEqual({ status: 200, outcome: "applied" });
    await webhook("charge.dispute.updated", {
      id: ref,
      object: "dispute",
      status: "under_review",
      payment_intent: paid.paymentIntent!.providerRef,
    });
    const won = (await commerce.adminDisputes({ authData: W.finance })).disputes.find(
      (x) => x.id === d.id,
    )!;
    expect(won.status).toBe("won");
    expect(won.closedAt).not.toBeNull();
  });

  it("mirrors chargeback withdrawals and reinstatements into the merchant wallet once", async () => {
    const o = await order();
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: W.family },
    );
    const pi = paid.paymentIntent!.providerRef;
    const ref = `dp_test_${randomBytes(6).toString("hex")}`;
    await webhook("charge.dispute.created", {
      id: ref,
      object: "dispute",
      amount: 21_000,
      currency: "aed",
      reason: "general",
      payment_intent: pi,
    });
    const before = (await commerce.connectBalance({ authData: W.owner })).balances.find(
      (b) => b.currency === "AED",
    );
    const withdrawn = {
      id: ref,
      object: "dispute",
      payment_intent: pi,
      balance_transactions: [
        { id: `txn_${randomBytes(6).toString("hex")}`, amount: -21_000, fee: 5_500, currency: "aed" },
      ],
    };
    expect(await webhook("charge.dispute.funds_withdrawn", withdrawn)).toEqual({
      status: 200,
      outcome: "applied",
    });
    // A second delivery of the same balance transaction (new event id) posts nothing.
    expect(await webhook("charge.dispute.funds_withdrawn", withdrawn)).toEqual({
      status: 200,
      outcome: "ignored",
    });
    const mid = (await commerce.connectBalance({ authData: W.owner })).balances.find(
      (b) => b.currency === "AED",
    )!;
    expect(mid.balanceMinor - (before?.balanceMinor ?? 0)).toBe(-26_500);
    expect(mid.disputedMinor - (before?.disputedMinor ?? 0)).toBe(21_000);
    expect(mid.stripeFeesMinor - (before?.stripeFeesMinor ?? 0)).toBe(5_500);

    await webhook("charge.dispute.funds_reinstated", {
      ...withdrawn,
      balance_transactions: [
        { id: `txn_${randomBytes(6).toString("hex")}`, amount: 21_000, fee: 0, currency: "aed" },
      ],
    });
    const after = (await commerce.connectBalance({ authData: W.owner })).balances.find(
      (b) => b.currency === "AED",
    )!;
    expect(after.disputedMinor).toBe(before?.disputedMinor ?? 0);
    expect(after.balanceMinor - (before?.balanceMinor ?? 0)).toBe(-5_500);
  });

  it("concedes an open dispute (Stripe closes it as lost; it stays accepted here)", async () => {
    const o = await order();
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: W.family },
    );
    const ref = `dp_test_${randomBytes(6).toString("hex")}`;
    await webhook("charge.dispute.created", {
      id: ref,
      object: "dispute",
      amount: 21_000,
      currency: "aed",
      reason: "duplicate",
      payment_intent: paid.paymentIntent!.providerRef,
    });
    const d = (await commerce.adminDisputes({ authData: W.finance })).disputes.find(
      (x) => x.providerRef === ref,
    )!;
    const res = await commerce.acceptDisputes(
      { idempotencyKey: idem(), disputeIds: [d.id] },
      { authData: W.finance },
    );
    expect(res.ok).toEqual([d.id]);
    await webhook("charge.dispute.closed", {
      id: ref,
      object: "dispute",
      status: "lost",
      payment_intent: paid.paymentIntent!.providerRef,
    });
    const closed = (await commerce.adminDisputes({ authData: W.finance })).disputes.find(
      (x) => x.id === d.id,
    )!;
    expect(closed.status).toBe("accepted");
  });

  it("takes an uploaded, virus-checked file as evidence and sends it with the submission", async () => {
    const o = await order();
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: W.family },
    );
    const ref = `dp_test_${randomBytes(6).toString("hex")}`;
    await webhook("charge.dispute.created", {
      id: ref,
      object: "dispute",
      amount: 21_000,
      currency: "aed",
      reason: "product_not_received",
      payment_intent: paid.paymentIntent!.providerRef,
    });
    const d = (await commerce.adminDisputes({ authData: W.finance })).disputes.find(
      (x) => x.providerRef === ref,
    )!;

    // Upload through platform/files exactly as the console does: signed PUT, complete, scan.
    const bytes = Buffer.from("%PDF-1.4 dispute evidence");
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "dispute_evidence",
        name: "receipt.pdf",
        mime: "application/pdf",
        sizeBytes: bytes.length,
      },
      { authData: W.finance },
    );
    const put = await fetch(up.uploadUrl, {
      method: "PUT",
      body: bytes,
      headers: { "content-type": "application/pdf" },
    });
    expect(put.ok).toBe(true);
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: up.file.id },
      { authData: W.finance },
    );

    const withFile = await commerce.addDisputeEvidence(
      { idempotencyKey: idem(), id: d.id, kind: "receipt", name: "Receipt", fileId: up.file.id },
      { authData: W.finance },
    );
    expect(withFile.evidence[0]).toMatchObject({
      fileId: up.file.id,
      mime: "application/pdf",
      sizeBytes: bytes.length,
      text: null,
    });
    // The same file twice is refused.
    await expect(
      commerce.addDisputeEvidence(
        { idempotencyKey: idem(), id: d.id, kind: "other", name: "Again", fileId: up.file.id },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "already_exists" });

    // The scan runs on the file-uploaded subscription; wait for its verdict.
    for (let i = 0; i < 50; i++) {
      const { files: info } = await files.fileInfo(
        { fileIds: [up.file.id] },
        { authData: W.finance },
      );
      if (info[0]?.status === "clean") break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const sent = await commerce.submitDisputeEvidence(
      { idempotencyKey: idem(), id: d.id },
      { authData: W.finance },
    );
    expect(sent.status).toBe("under_review");
  });

  it("is staff-only", async () => {
    await expect(commerce.adminDisputes({ authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});

describe("resolution cases", () => {
  it("a family opens one, replies; staff update with an internal note; the family never sees it", async () => {
    const opened = await commerce.openCase(
      {
        idempotencyKey: idem(),
        category: "billing",
        subject: "Charged twice",
        description: "I was charged twice for the away kit last week.",
      },
      { authData: W.family },
    );
    expect(opened.number).toMatch(/^CASE-/);
    expect(opened.priority).toBe("high");
    expect(opened.payer.userId).toBe(W.family.userID);
    expect(opened.nextStatuses).toEqual([]); // a family gets no staff transitions
    expect(opened.sla.state).toBe("on_track");

    const updated = await commerce.updateCase(
      {
        idempotencyKey: idem(),
        id: opened.id,
        status: "awaiting_family",
        assigneeUserId: W.admin.userID,
        note: { body: "Check the ledger for a duplicate", internal: true },
      },
      { authData: W.finance },
    );
    expect(updated.status).toBe("awaiting_family");
    expect(updated.assigneeUserId).toBe(W.admin.userID);
    expect(updated.nextStatuses).toEqual(["in_progress", "resolved"]);
    expect(updated.notes[0]!.internal).toBe(true);

    const mine = (await commerce.myCases({ authData: W.family })).cases.find(
      (c) => c.id === opened.id,
    )!;
    expect(mine.notes).toEqual([]); // internal note stripped
    expect(mine.nextStatuses).toEqual([]);

    const replied = await commerce.replyToCase(
      { idempotencyKey: idem(), id: opened.id, body: "Here is the second receipt." },
      { authData: W.family },
    );
    expect(replied.status).toBe("in_progress");
    expect(replied.notes.map((n) => n.byName).every((n) => n.length > 0)).toBe(true);

    // Resolving needs an outcome.
    await expect(
      commerce.updateCase(
        { idempotencyKey: idem(), id: opened.id, status: "resolved" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    const staffList = await commerce.adminCases({ status: "in_progress" }, { authData: W.finance });
    expect(staffList.cases.map((c) => c.id)).toContain(opened.id);
  });

  it("staff open one for a payer; another family cannot read it", async () => {
    const made = await commerce.createCase(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        category: "facilities",
        subject: "Locker room",
        description: "The locker room was left unclean after the session.",
      },
      { authData: W.finance },
    );
    expect(made.priority).toBe("normal");
    expect(made.nextStatuses).toEqual(["in_progress", "awaiting_family", "resolved"]);
    const theirs = await commerce.myCases({ authData: W.family2 });
    expect(theirs.cases.map((c) => c.id)).not.toContain(made.id);
  });

  it("reads one case: the payer without internal notes, staff whole, anyone else not_found", async () => {
    const made = await commerce.createCase(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        category: "billing",
        subject: "Refund timing",
        description: "When will the refund for the cancelled camp arrive?",
      },
      { authData: W.finance },
    );
    await commerce.updateCase(
      {
        idempotencyKey: idem(),
        id: made.id,
        note: { body: "Ledger shows pending", internal: true },
      },
      { authData: W.finance },
    );
    const asPayer = await commerce.resolutionCase({ id: made.id }, { authData: W.family });
    expect(asPayer.id).toBe(made.id);
    expect(asPayer.notes).toEqual([]);
    expect(asPayer.nextStatuses).toEqual([]);
    const asStaff = await commerce.resolutionCase({ id: made.id }, { authData: W.finance });
    expect(asStaff.notes.map((n) => n.internal)).toEqual([true]);
    expect(asStaff.nextStatuses.length).toBeGreaterThan(0);
    await expect(
      commerce.resolutionCase({ id: made.id }, { authData: W.family2 }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("payment plans", () => {
  it("answers the enriched plan (payer, invoice number, paid, next due) and cancels in bulk", async () => {
    const o = await order();
    const plan = await commerce.createPaymentPlan(
      {
        idempotencyKey: idem(),
        invoiceId: o.invoiceId!,
        count: 2,
        firstDueOn: "2099-01-01",
        interval: "monthly",
        autopay: false,
      },
      { authData: W.finance },
    );
    expect(plan.invoiceNumber).toBe(o.invoice!.number);
    expect(plan.payer.userId).toBe(W.family.userID);
    expect(plan.paidMinor).toBe(0);
    expect(plan.nextDue).toEqual({ dueOn: "2099-01-01", amount: plan.instalments[0]!.amount });

    const listed = (await commerce.adminPaymentPlans({ authData: W.finance })).plans.find(
      (p) => p.id === plan.id,
    )!;
    expect(listed.payer.userId).toBe(W.family.userID);

    const res = await commerce.cancelPaymentPlans(
      { idempotencyKey: idem(), planIds: [plan.id] },
      { authData: W.finance },
    );
    expect(res.ok).toEqual([plan.id]);
    const after = (await commerce.adminPaymentPlans({ authData: W.finance })).plans.find(
      (p) => p.id === plan.id,
    )!;
    expect(after.status).toBe("cancelled");
  });
});
