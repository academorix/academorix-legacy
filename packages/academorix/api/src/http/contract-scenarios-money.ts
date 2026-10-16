import { newIdempotencyKey } from "../idempotency";
import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for money's back office (BE-1, disputes · cases · payment plans · ZATCA).
 * Spread into `SCENARIOS` (contract-scenarios.ts). Unlike the read-only scenarios these WRITE
 * (a resolution case is opened and worked): recorded by `smoke:http --record` against the
 * smoke namespace's throw-away database and replayed by `contract.test.ts`, where the recorded
 * ids flow back into the follow-up calls. Dispute and plan writes need existing records the
 * seeds don't create, so they run only when a read finds one.
 */

export const MONEY_OPS_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-money-ops",
    persona: "owner",
    async run(api) {
      await api.me();
      const invoices = await api.adminInvoices();
      const disputes = await api.adminDisputes();
      const open = disputes.find((d) => d.status === "needs_response");
      const cases = await api.adminCases();
      // Any payer we can find: an invoice's, a household's, or one who already has a case.
      const payer =
        invoices[0]?.payerUserId ?? (await api.adminPayers())[0]?.userId ?? cases[0]?.payer.userId;
      const out: Record<string, unknown> = {
        adminDisputes: disputes,
        adminCases: cases,
        adminPaymentPlans: await api.adminPaymentPlans(),
      };
      if (invoices[0]) out.zatcaPreview = await api.zatcaPreview({ invoiceId: invoices[0].id });
      if (open)
        out.addDisputeEvidence = await api.addDisputeEvidence({
          idempotencyKey: newIdempotencyKey(),
          disputeId: open.id,
          kind: "attendance_record",
          name: "Attendance summary",
          text: "Attended every booked session in the disputed period (contract scenario).",
        });
      if (payer) {
        const made = await api.createCase({
          idempotencyKey: newIdempotencyKey(),
          payerUserId: payer,
          category: "billing",
          subject: "Duplicate charge on the kit order",
          description: "Raised from the contract scenario to exercise the case lifecycle.",
        });
        out.createCase = made;
        out.updateCase = await api.updateCase({
          idempotencyKey: newIdempotencyKey(),
          caseId: made.id,
          status: "in_progress",
          note: { body: "Checking the ledger for a duplicate posting", internal: true },
        });
      }
      return out;
    },
  },
  {
    name: "family-cases",
    persona: "family",
    async run(api) {
      await api.me();
      const opened = await api.openCase({
        idempotencyKey: newIdempotencyKey(),
        category: "session_quality",
        subject: "Session ended early",
        description: "The Saturday session finished twenty minutes before the scheduled end.",
      });
      return {
        openCase: opened,
        replyToCase: await api.replyToCase({
          idempotencyKey: newIdempotencyKey(),
          caseId: opened.id,
          body: "Adding that the coach didn't say why.",
        }),
        myCases: await api.myCases(),
      };
    },
  },
];
