import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { connectRow } from "./api-connect";
import { DisputeRow, type DisputeE } from "./entities";
import { tenantRoot, userActor, writeOp } from "./op";
import { me, read, staff } from "./shared";
import { paymentProvider } from "./stripe";

/*
 * Disputes (backlog 2.2): the signed `charge.dispute.*` webhooks open and close a row; this is the
 * academy's side — list them and answer with TEXT evidence. Evidence is sent to Stripe on the
 * academy's connected account; we keep only the field names (never the text). File evidence
 * (receipts, signed waivers) needs platform/files → Stripe Files and is the next slice.
 * `finance.manage`.
 */

/** Stripe's text-only evidence fields. */
export const EVIDENCE_FIELDS = [
  "access_activity_log",
  "cancellation_rebuttal",
  "customer_email_address",
  "customer_name",
  "duplicate_charge_explanation",
  "product_description",
  "refund_policy_disclosure",
  "refund_refusal_explanation",
  "service_date",
  "uncategorized_text",
] as const;
const MAX_LEN = 20_000;

export interface DisputeWire {
  id: string;
  amount: { amountMinor: number; currency: string };
  reason: string;
  status: string;
  openedAt: string;
  evidenceDueBy: string;
  submittedAt: string | null;
  closedAt: string | null;
  /** Evidence field names already saved. */
  evidenceKinds: string[];
}

const wire = (d: DisputeE): DisputeWire => ({
  id: d.id,
  amount: { amountMinor: d.amountMinor, currency: d.currency },
  reason: d.reason,
  status: d.status,
  openedAt: d.openedAt.toISOString(),
  evidenceDueBy: d.evidenceDueBy.toISOString(),
  submittedAt: d.submittedAt?.toISOString() ?? null,
  closedAt: d.closedAt?.toISOString() ?? null,
  evidenceKinds: [...new Set(d.evidence.map((e) => e.kind))],
});

/** `GET /commerce/admin/disputes` — newest first. */
export const listDisputes = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/admin/disputes" },
  async (): Promise<{ disputes: DisputeWire[] }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      const rows = await read(a, (em) =>
        em.find(DisputeRow, {}, { orderBy: { openedAt: "desc" }, limit: 100 }),
      );
      return { disputes: rows.map(wire) };
    }),
);

export interface SubmitEvidenceRequest {
  id: string;
  /** Field → text, from `EVIDENCE_FIELDS`. */
  fields: Record<string, string>;
  /** true: send to the bank now (final, once). false: save a draft with Stripe. */
  submit: boolean;
  idempotencyKey: Header<"Idempotency-Key">;
}

/** `POST /commerce/admin/disputes/:id/evidence` — save or submit text evidence. */
export const submitDisputeEvidence = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/disputes/:id/evidence",
    tags: ["financial"],
  },
  async (req: SubmitEvidenceRequest): Promise<{ dispute: DisputeWire }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      const entries = Object.entries(req.fields ?? {});
      if (entries.length === 0) throw APIError.invalidArgument("fields is empty");
      for (const [k, v] of entries) {
        if (!(EVIDENCE_FIELDS as readonly string[]).includes(k))
          throw APIError.invalidArgument(`unknown evidence field: ${k}`);
        if (typeof v !== "string" || v.length === 0 || v.length > MAX_LEN)
          throw APIError.invalidArgument(`${k} must be 1–${MAX_LEN} characters`);
      }
      const dispute = await writeOp(
        userActor(a),
        {
          op: "disputeEvidence",
          key: req.idempotencyKey,
          request: { id: req.id, fields: req.fields, submit: req.submit },
        },
        async (tx) => {
          const d = await tx.em.findOne(DisputeRow, { id: req.id as never });
          if (!d) throw APIError.notFound("dispute not found");
          if (d.status !== "needs_response")
            throw APIError.failedPrecondition("This dispute no longer accepts evidence");
          const acct = (await connectRow(tx.em))?.account_ref ?? null;
          const out = await paymentProvider().submitDisputeEvidence({
            disputeRef: d.providerRef,
            accountRef: acct,
            evidence: req.fields,
            submit: req.submit,
            idempotencyKey: `${tx.tenantID}:dispute:${d.id}:${req.idempotencyKey}`,
          });
          const at = tx.now.toISOString();
          d.evidence = [
            ...d.evidence,
            ...entries.map(([kind]) => ({
              kind,
              name: kind,
              addedAt: at,
              addedByUserId: a.userID,
            })),
          ];
          if (req.submit) {
            d.status = "under_review";
            d.submittedAt = tx.now;
          }
          await tx.audit({
            action: req.submit ? "dispute.evidence_submitted" : "dispute.evidence_saved",
            scopePath: await tenantRoot(tx),
            target: { type: "dispute", id: d.id, label: d.id },
            changes: [
              { field: "evidenceFields", after: entries.map(([k]) => k).join(","), class: "internal" },
              { field: "providerStatus", after: out.status, class: "internal" },
            ],
          });
          return wire(d);
        },
      );
      return { dispute };
    }),
);
