import { randomUUID, createHash } from "node:crypto";

import {
  canTransitionDispute,
  disputeEvidencePlan,
  disputeSubmitBlocker,
  evidenceId,
  evidenceInputBlocker,
  type EvidenceKind,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { files } from "~encore/clients";
import { guard } from "../../lib/errors";
import { DisputeRow, type EvidenceJson } from "./entities";
import { tenantRoot, userActor, writeOp } from "./op";
import { presentDisputes, type DisputeOutWire } from "./present";
import { me, staff } from "./shared";
import { paymentProvider } from "./stripe";
import { disputeWire } from "./views";
import type { BulkResultWire, DisputeWire } from "./wire";

/*
 * Disputes (card chargebacks, REMAINING-TASKS 2.2, ADR 0012). The signed `charge.dispute.*`
 * webhooks open, update and close a row (webhook.ts); this is the academy's side, all
 * `disputes.manage`:
 *
 *   list        newest first, with the deadline, the evidence checklist and why it can't be sent
 *   evidence    a FILE (uploaded to platform/files with purpose `dispute_evidence`, then attached
 *               to the dispute here) or a written STATEMENT; removable until submitted
 *   submit      every file is handed over by platform/files (clean only) and uploaded to Stripe
 *               Files, then the evidence hash goes to the dispute with `submit=true` — ON the
 *               account the charge was made on (direct charges: the academy's account). Final.
 *   accept      concede: Stripe closes the dispute as lost
 *
 * Statement text and file bytes are never logged or audited (the audit records kinds, counts and
 * ids); file bytes pass through memory only. Tenant from AuthData; the Stripe account comes from
 * the dispute row (set from the verified Connect event), never from the request.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const EVIDENCE_KINDS: readonly EvidenceKind[] = [
  "receipt",
  "attendance_record",
  "customer_communication",
  "cancellation_policy",
  "service_documentation",
  "other",
];

/** The stored wire of a write (replayable as-is) → the contract's view. */
async function one(d: DisputeWire): Promise<DisputeOutWire> {
  const [out] = await presentDisputes(me(), async () => [d]);
  return out!;
}

/** `GET /commerce/admin/disputes` */
export const adminDisputes = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/admin/disputes" },
  async (): Promise<{ disputes: DisputeOutWire[] }> =>
    guard(async () => {
      const a = me();
      staff(a, "disputes.manage");
      return {
        disputes: await presentDisputes(a, async (em) =>
          (await em.find(DisputeRow, {}, { orderBy: { openedAt: "desc" } })).map(disputeWire),
        ),
      };
    }),
);

export interface AddEvidenceRequest extends Idem {
  id: string;
  kind: string;
  /** What it is ("Receipt INV-0042", "WhatsApp thread with the parent"). */
  name: string;
  /** An uploaded file (`fil_…`, purpose `dispute_evidence`, uploaded by the caller). */
  fileId?: string | null;
  /** Or a written statement (≤ 20,000 characters). */
  text?: string | null;
}

/**
 * `POST /commerce/admin/disputes/:id/evidence` — add a file or a written statement. A file is
 * attached to the dispute in platform/files (so `disputes.manage` staff can read it back).
 */
export const addDisputeEvidence = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/disputes/:id/evidence",
    tags: ["financial"],
  },
  async (req: AddEvidenceRequest): Promise<DisputeOutWire> =>
    guard(async () => {
      const a = me();
      staff(a, "disputes.manage");
      if (!(EVIDENCE_KINDS as readonly string[]).includes(req.kind))
        throw APIError.invalidArgument(`kind must be one of ${EVIDENCE_KINDS.join(", ")}`);
      const why = evidenceInputBlocker(req);
      if (why) throw APIError.invalidArgument(why);
      if (req.fileId) fromPublicId("file", req.fileId);
      const done = await writeOp(
        userActor(a),
        { op: "addDisputeEvidence", key: req.idempotencyKey, request: req },
        async (tx) => {
          const d = await tx.em.findOne(DisputeRow, { id: req.id as never });
          if (!d) throw APIError.notFound("dispute not found");
          if (d.status !== "needs_response")
            throw APIError.failedPrecondition("This dispute isn't awaiting a response");
          if (req.fileId) {
            // A file answers one dispute only (it is owned by that dispute in platform/files).
            const used = await tx.em.execute<{ id: string }[]>(
              `SELECT id::text AS id FROM disputes
                WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                  AND evidence @> ?::jsonb LIMIT 1`,
              [JSON.stringify([{ fileId: req.fileId }])],
            );
            if (used.length)
              throw APIError.alreadyExists("This file is already part of a dispute's evidence");
          }
          let file: { mime: string; sizeBytes: number } | null = null;
          if (req.fileId) {
            // Check the purpose first (attaching changes the file's owner in platform/files).
            const { files: info } = await files.fileInfo({ fileIds: [req.fileId] });
            if (!info[0]) throw APIError.notFound("file not found");
            if (info[0].purpose !== "dispute_evidence")
              throw APIError.invalidArgument("Upload the file as dispute evidence");
            // Only the uploader's own file; it becomes owned by the dispute.
            const { files: got } = await files.attachFiles({
              fileIds: [req.fileId],
              ownerId: d.id,
              readers: [],
            });
            const f = got[0];
            if (!f) throw APIError.notFound("file not found");
            file = { mime: f.mime, sizeBytes: f.sizeBytes };
          }
          const item: EvidenceJson = {
            id: randomUUID(),
            kind: req.kind,
            name: req.name.trim(),
            addedAt: tx.now.toISOString(),
            addedByUserId: a.userID,
            fileId: req.fileId ?? null,
            mime: file?.mime ?? null,
            sizeBytes: file?.sizeBytes ?? null,
            text: req.fileId ? null : (req.text ?? "").trim(),
            providerFileRef: null,
          };
          d.evidence = [...d.evidence, item];
          await tx.audit({
            action: "dispute.evidence_added",
            scopePath: await tenantRoot(tx),
            target: { type: "dispute", id: d.id, label: d.providerRef },
            changes: [
              { field: "evidenceKind", after: req.kind, class: "public" },
              { field: "evidenceForm", after: req.fileId ? "file" : "statement", class: "public" },
              ...(req.fileId
                ? [{ field: "fileId", after: req.fileId, class: "internal" as const }]
                : []),
            ],
          });
          return disputeWire(d);
        },
      );
      return one(done);
    }),
);

/** `POST /commerce/admin/disputes/:id/evidence/remove` — take a piece of evidence out before submitting. */
export const removeDisputeEvidence = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/disputes/:id/evidence/remove",
    tags: ["financial"],
  },
  async (req: Idem & { id: string; evidenceId: string }): Promise<DisputeOutWire> =>
    guard(async () => {
      const a = me();
      staff(a, "disputes.manage");
      const done = await writeOp(
        userActor(a),
        { op: "removeDisputeEvidence", key: req.idempotencyKey, request: req },
        async (tx) => {
          const d = await tx.em.findOne(DisputeRow, { id: req.id as never });
          if (!d) throw APIError.notFound("dispute not found");
          if (d.status !== "needs_response")
            throw APIError.failedPrecondition("Evidence can't change once the dispute is answered");
          const at = d.evidence.findIndex((e, i) => evidenceId(e, i) === req.evidenceId);
          if (at < 0) throw APIError.notFound("evidence not found");
          const gone = d.evidence[at]!;
          // Ids of the remaining legacy items stay positional, so give them their id now.
          d.evidence = d.evidence
            .map((e, i) => ({ ...e, id: evidenceId(e, i) }))
            .filter((_, i) => i !== at);
          await tx.audit({
            action: "dispute.evidence_removed",
            scopePath: await tenantRoot(tx),
            target: { type: "dispute", id: d.id, label: d.providerRef },
            changes: [
              { field: "evidenceKind", before: gone.kind, class: "public" },
              { field: "evidenceForm", before: gone.fileId ? "file" : "statement", class: "public" },
            ],
          });
          return disputeWire(d);
        },
      );
      return one(done);
    }),
);

/**
 * `POST /commerce/admin/disputes/:id/submit` — send the evidence to the card network through
 * Stripe (final). Files are uploaded to Stripe Files on the dispute's account first; a file
 * still being virus-checked (or one that failed) stops the submission with a clear message.
 */
export const submitDisputeEvidence = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/disputes/:id/submit",
    tags: ["financial"],
  },
  async (req: Idem & { id: string }): Promise<DisputeOutWire> =>
    guard(async () => {
      const a = me();
      staff(a, "disputes.manage");
      const done = await writeOp(
        userActor(a),
        { op: "submitDispute", key: req.idempotencyKey, request: req },
        async (tx) => {
          const d = await tx.em.findOne(DisputeRow, { id: req.id as never });
          if (!d) throw APIError.notFound("dispute not found");
          const blocker = disputeSubmitBlocker(
            {
              status: d.status as never,
              evidence: d.evidence as never,
              evidenceDueBy: d.evidenceDueBy.toISOString(),
            },
            tx.now,
          );
          if (blocker) throw APIError.failedPrecondition(blocker);
          const plan = disputeEvidencePlan(d.evidence as never);
          if (!plan.ok) throw APIError.failedPrecondition(plan.blocker);
          const provider = paymentProvider();
          const accountRef = d.accountRef ?? null;
          const evidence: Record<string, string> = { ...plan.text };
          const uploaded = new Map<string, string>();
          for (const f of plan.files) {
            const item = d.evidence.find((e, i) => evidenceId(e, i) === f.evidenceId);
            let ref = item?.providerFileRef ?? null;
            if (!ref) {
              const got = await files.providerHandoff({
                fileId: f.fileId,
                ownerId: d.id,
                purpose: "dispute_evidence",
              });
              ref = (
                await provider.uploadDisputeFile({
                  accountRef,
                  name: got.file.name,
                  mime: got.file.mime,
                  bytes: new Uint8Array(Buffer.from(got.contentBase64, "base64")),
                  idempotencyKey: `${tx.tenantID}:dispute-file:${d.id}:${f.fileId}`,
                })
              ).id;
            }
            uploaded.set(f.evidenceId, ref);
            evidence[f.field] = ref;
          }
          // Same evidence → same key (a retry after a failure is safe); changed evidence → new key.
          const digest = createHash("sha256")
            .update(JSON.stringify(Object.entries(evidence).sort()))
            .digest("hex")
            .slice(0, 16);
          const out = await provider.submitDisputeEvidence({
            disputeRef: d.providerRef,
            accountRef,
            evidence,
            idempotencyKey: `${tx.tenantID}:dispute-submit:${d.id}:${digest}`,
          });
          d.evidence = d.evidence.map((e, i) => {
            const ref = uploaded.get(evidenceId(e, i));
            return { ...e, id: evidenceId(e, i), providerFileRef: ref ?? e.providerFileRef ?? null };
          });
          d.status = out.status === "won" || out.status === "lost" ? out.status : "under_review";
          d.submittedAt = tx.now;
          await tx.audit({
            action: "dispute.evidence_submitted",
            scopePath: await tenantRoot(tx),
            target: { type: "dispute", id: d.id, label: d.providerRef },
            changes: [
              { field: "evidence", after: d.evidence.length, class: "public" },
              { field: "files", after: plan.files.length, class: "public" },
              { field: "stripeFields", after: Object.keys(evidence).sort().join(","), class: "internal" },
            ],
          });
          return disputeWire(d);
        },
      );
      return one(done);
    }),
);

/** `POST /commerce/admin/disputes/accept` — concede (bulk): Stripe closes each as lost. */
export const acceptDisputes = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/disputes/accept",
    tags: ["financial"],
  },
  async (req: Idem & { disputeIds: string[] }): Promise<BulkResultWire> =>
    guard(async () => {
      const a = me();
      staff(a, "disputes.manage");
      const ok: string[] = [];
      const failed: { id: string; message: string }[] = [];
      for (const id of req.disputeIds)
        try {
          await writeOp(
            userActor(a),
            { op: "acceptDispute", key: `${req.idempotencyKey}.${id}`, request: { id } },
            async (tx) => {
              const d = await tx.em.findOne(DisputeRow, { id: id as never });
              if (!d) throw APIError.notFound("dispute not found");
              if (!canTransitionDispute(d.status as never, "accepted"))
                throw APIError.failedPrecondition("This dispute can't be accepted now");
              await paymentProvider().closeDispute({
                disputeRef: d.providerRef,
                accountRef: d.accountRef ?? null,
                idempotencyKey: `${tx.tenantID}:dispute-close:${d.id}`,
              });
              d.status = "accepted";
              d.closedAt = tx.now;
              await tx.audit({
                action: "dispute.accepted",
                scopePath: await tenantRoot(tx),
                target: { type: "dispute", id: d.id, label: d.providerRef },
              });
            },
          );
          ok.push(id);
        } catch (e) {
          failed.push({ id, message: e instanceof Error ? e.message : "failed" });
        }
      return { ok, failed };
    }),
);
