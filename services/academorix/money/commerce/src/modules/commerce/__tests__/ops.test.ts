import { fromPublicId } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../../../platform/files/src/modules/files/actions/scan.action";
import { fakeStripeState, signStripePayload } from "../services/stripe.service";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../actions/webhook.action";
import { overrideInstalmentPlans } from "../services/instalments.service";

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
  overrideInstalmentPlans(true); // plans are refused by default (money audit J-L4)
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

    const key = idem();
    const withEvidence = await commerce.addDisputeEvidence(
      { idempotencyKey: key, id: d.id, kind: "receipt", name: "receipt.pdf" },
      { authData: W.finance },
    );
    expect(withEvidence.evidence).toHaveLength(1);
    expect(withEvidence.submitBlocker).toBeNull();
    // Same key → same answer, no second piece of evidence.
    const again = await commerce.addDisputeEvidence(
      { idempotencyKey: key, id: d.id, kind: "receipt", name: "receipt.pdf" },
      { authData: W.finance },
    );
    expect(again.evidence).toHaveLength(1);

    // Text evidence is kept for Stripe but never returned; an unknown kind is refused.
    const withText = await commerce.addDisputeEvidence(
      {
        idempotencyKey: idem(),
        id: d.id,
        kind: "attendance_record",
        name: "Register",
        text: "Attended 4 of 4 sessions",
      },
      { authData: W.finance },
    );
    expect(withText.evidence).toHaveLength(2);
    expect(JSON.stringify(withText)).not.toContain("Attended 4 of 4");
    await expect(
      commerce.addDisputeEvidence(
        { idempotencyKey: idem(), id: d.id, kind: "selfie", name: "x" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });

    const sent = await commerce.submitDisputeEvidence(
      { idempotencyKey: idem(), id: d.id },
      { authData: W.finance },
    );
    expect(sent.status).toBe("under_review");
    expect(sent.deadline.urgency).toBe("closed");

    // A second dispute can be conceded in bulk; one that is already under review cannot.
    const res = await commerce.acceptDisputes(
      { idempotencyKey: idem(), disputeIds: [d.id] },
      { authData: W.finance },
    );
    expect(res.ok).toEqual([]);
    expect(res.failed).toHaveLength(1);
  });

  it("attaches the caller's own clean dispute_evidence upload, and nothing else", async () => {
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
      reason: "fraudulent",
      payment_intent: paid.paymentIntent!.providerRef,
    });
    const { disputes } = await commerce.adminDisputes({ authData: W.finance });
    const d = disputes.find((x) => x.providerRef === ref)!;
    const add = (fileId: string) =>
      commerce.addDisputeEvidence(
        { idempotencyKey: idem(), id: d.id, kind: "receipt", name: "receipt.pdf", fileId },
        { authData: W.finance },
      );

    // Wrong purpose, someone else's upload, and an unscanned file are all refused.
    await expect(add(await upload(W.finance, "expense_receipt"))).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(add(await upload(W.owner, "dispute_evidence"))).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(add(await upload(W.finance, "dispute_evidence", false))).rejects.toMatchObject({
      code: "failed_precondition",
    });

    const fileId = await upload(W.finance, "dispute_evidence");
    const out = await add(fileId);
    expect(out.evidence.at(-1)?.fileId).toBe(fileId);
    // Attached to the dispute: finance (disputes.manage) may now download it.
    const url = await files.downloadUrl({ fileId }, { authData: W.finance });
    expect(url.url).toBeTruthy();

    // A second receipt spills to uncategorized_file; a third has no Stripe field left.
    await add(await upload(W.finance, "dispute_evidence"));
    await expect(add(await upload(W.finance, "dispute_evidence"))).rejects.toMatchObject({
      code: "failed_precondition",
    });

    // On submit each file goes to Stripe Files and its field carries the Stripe file id.
    await commerce.submitDisputeEvidence(
      { idempotencyKey: idem(), id: d.id },
      { authData: W.finance },
    );
    const sent = fakeStripeState.disputes.get(ref)!;
    expect(sent.receipt).toMatch(/^file_fake_/);
    expect(sent.uncategorized_file).toMatch(/^file_fake_/);
    expect(sent.receipt).not.toBe(sent.uncategorized_file);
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

/** A real upload by `by`; `scanned` runs the scan verdict so the file is clean. */
async function upload(by: AuthData, purpose: string, scanned = true) {
  const up = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "receipt.pdf", mime: "application/pdf", sizeBytes: 5 },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", W.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "application/pdf" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  if (scanned)
    await onFileUploaded({
      version: 1,
      dedupeKey: up.file.id,
      tenantId: W.tenantId,
      fileId: up.file.id,
      purpose,
      ownerId: null,
      mime: "application/pdf",
      sizeBytes: 5,
      occurredAt: new Date().toISOString(),
    });
  return up.file.id;
}

describe("case note files (row 15.30)", () => {
  it("a family-visible note's files reach the payer; an internal note's never do", async () => {
    const made = await commerce.createCase(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        category: "billing",
        subject: "Double charge",
        description: "I was charged twice for the March fee, statement attached.",
      },
      { authData: W.finance },
    );
    const wrong = await upload(W.finance, "document");
    expect(
      await commerce
        .updateCase(
          {
            idempotencyKey: idem(),
            id: made.id,
            note: { body: "See file", internal: false, fileIds: [wrong] },
          },
          { authData: W.finance },
        )
        .then(
          () => "ok",
          (e: { code?: string }) => e.code,
        ),
    ).toBe("invalid_argument");

    const shared = await upload(W.finance, "commerce_attachment");
    const internal = await upload(W.finance, "commerce_attachment");
    await commerce.updateCase(
      {
        idempotencyKey: idem(),
        id: made.id,
        note: { body: "Your refund receipt", internal: false, fileIds: [shared] },
      },
      { authData: W.finance },
    );
    const staffView = await commerce.updateCase(
      {
        idempotencyKey: idem(),
        id: made.id,
        note: { body: "", internal: true, fileIds: [internal] },
      },
      { authData: W.finance },
    );
    expect(staffView.notes.map((n) => n.fileIds)).toEqual([[shared], [internal]]);
    const fam = { authData: W.family };
    expect((await files.downloadUrl({ fileId: shared }, fam)).url).toBeTruthy();
    await expect(files.downloadUrl({ fileId: internal }, fam)).rejects.toMatchObject({
      code: "not_found",
    });
    const asPayer = await commerce.resolutionCase({ id: made.id }, fam);
    expect(asPayer.notes.flatMap((n) => n.fileIds)).toEqual([shared]);

    // The family's own reply carries a photo; staff read it through cases.manage.
    const photo = await upload(W.family, "commerce_attachment");
    await commerce.replyToCase(
      { idempotencyKey: idem(), id: made.id, body: "Here's my bank statement", fileIds: [photo] },
      fam,
    );
    expect((await files.downloadUrl({ fileId: photo }, { authData: W.finance })).url).toBeTruthy();
    await expect(
      files.downloadUrl({ fileId: photo }, { authData: W.family2 }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("the durable idempotency row is per caller (C-37, review M3)", () => {
  const product = (key: string, who: AuthData) =>
    commerce.upsertProduct(
      {
        idempotencyKey: key,
        kind: "kit",
        name: "Shared-key kit",
        description: "x",
        priceMinor: 1_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: who },
    );

  it("the same caller replays; another member with the same key and body is refused and learns nothing", async () => {
    const key = idem();
    const first = await product(key, W.owner);
    expect((await product(key, W.owner)).id).toBe(first.id);
    const refused = await product(key, W.admin).then(
      () => null,
      (e: { code?: string; message?: string }) => e,
    );
    expect(refused?.code).toBe("failed_precondition");
    expect(JSON.stringify(refused)).not.toContain(first.id);
  });

  it("a provider webhook retry (a system actor with a stable label) still replays", async () => {
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      object: "event",
      type: "ping.retry_test",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      data: { object: {} },
    });
    const sig = signStripePayload(body, SECRET);
    await handleStripeWebhook(body, sig, SECRET);
    await expect(handleStripeWebhook(body, sig, SECRET)).resolves.toBeDefined();
  });
});
