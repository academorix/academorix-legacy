// Academorix file contract:
// Purpose: queue action, part of the documents module.
// Boundary: what queue.action declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import {
  checkReviewDecision,
  sortReviewQueue,
  validateRejectionReason,
  type NotificationIntent,
} from "@academorix/domain";
import { requestLog } from "@academorix/backend-kit/request-log";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import log from "encore.dev/log";
import { files, iam, people } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { ActionContext, Caller } from "#lib/kit/action";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { DocRow, type Doc } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { uploadedNotices } from "../functions/update-notices.function";
import { careAthletes, notify, queueRows, today } from "../services/views.service";
import type { DocumentQueueWire, QueueDocumentWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";
import { callerName } from "./caller-name";

/*
 * The review queue. `documentQueue` is generated (prepareQueue, documentQueueHandler and finishQueue
 * are its three steps); `rejectDocument` and `attachDocumentFile` are written by hand: each reads
 * the row and another service's answer between two transactions, and decides the permission from
 * them, so the generated order does not fit.
 */

/** The filters of the queue; `uploadedBy` is a `usr_` id. */
type QueueFilters = {
  state?: string;
  expiring?: boolean;
  athleteId?: string;
  uploadedBy?: string;
};

/** The input check that ran after the permission check and before the connection; returns the id it checked. */
export function prepareQueue(q: QueueFilters): string | undefined {
  if (q.uploadedBy) fromPublicId("user", q.uploadedBy);
  return q.uploadedBy;
}

export async function documentQueueHandler(
  { em }: ActionContext,
  q: QueueFilters,
  _uploadedBy: string | undefined,
): Promise<Doc[]> {
  return em.find(
    DocRow,
    {
      state: { $ne: "archived" },
      ...(q.athleteId ? { athleteId: q.athleteId as never } : {}),
      ...(q.uploadedBy ? { uploadedBy: q.uploadedBy as never } : {}),
    },
    { limit: 1000 },
  );
}

/** After the transaction has closed: the rows the caller may review, with the file info of the files service. */
export async function finishQueue(
  docs: Doc[],
  a: Caller,
  q: QueueFilters,
): Promise<DocumentQueueWire> {
  const all = await queueRows(
    docs.filter((d) => can(a, "documents.manage", d.scopePath)),
    a,
  );
  const rows = sortReviewQueue(
    all.filter(
      (r) =>
        (!q.state || q.state === "all" || r.state === q.state) &&
        (!q.expiring || r.status === "expiring" || r.status === "expired"),
    ),
    today(),
  );
  return {
    rows,
    counts: {
      pending: all.filter((r) => r.state === "pending").length,
      rejected: all.filter((r) => r.state === "rejected").length,
      verified: all.filter((r) => r.state === "verified").length,
      expiring: all.filter((r) => r.status === "expiring").length,
      expired: all.filter((r) => r.status === "expired").length,
    },
    canReview: true,
  };
}

export const rejectDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/documents/:documentId/reject",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    documentId: string;
    reason: string;
  }): Promise<QueueDocumentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      fromPublicId("document", req.documentId);
      const why = validateRejectionReason(req.reason);
      if (why) throw coded.invalidArgument("documents_invalid_argument", why);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "rejectDocument",
          key: req.idempotencyKey,
        },
        async () => {
          const d0 = await withTenant(await getOrm(), a, (em) =>
            em.findOne(DocRow, { id: req.documentId as never }),
          );
          if (!d0) throw coded.notFound("documents_document_not_found", "document not found");
          requirePermission(a, "documents.manage", d0.scopePath);
          const block = checkReviewDecision(
            { verifiedAt: d0.state === "verified" ? "x" : null } as never,
            "reject",
          );
          if (block) throw coded.failedPrecondition("documents_failed_precondition", block);
          // people owns the record: the rejection is made there, then mirrored here.
          await people.rejectDocument({
            idempotencyKey: req.idempotencyKey,
            documentId: req.documentId,
            reason: req.reason.trim(),
          });
          const d = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOneOrFail(DocRow, { id: req.documentId as never });
            row.state = "rejected";
            row.rejection = {
              rejectedBy: a.userID,
              rejectedByName: await callerName(a),
              rejectedAt: new Date().toISOString(),
              reason: req.reason.trim(),
            };
            row.updatedAt = new Date();
            return row;
          });
          const guardians =
            (await careAthletes([d.athleteId])).get(d.athleteId)?.guardianUserIds ?? [];
          await notify(
            guardians.map((g) => ({
              category: "documents",
              kind: "document_rejected",
              dedupeKey: `document_rejected:${d.id}:${d.rejection!.rejectedAt}:${g}`,
              recipientUserId: g,
              athleteId: d.athleteId,
              title: `A new copy of ${d.athleteName.split(" ")[0]}'s ${d.type.replace(/_/g, " ")} is needed`,
              body: d.rejection!.reason,
              createdAt: new Date().toISOString(),
              data: {
                documentId: d.id,
                athleteId: d.athleteId,
                athleteFirstName: d.athleteName.split(" ")[0] ?? d.athleteName,
                documentLabel: d.type.replace(/_/g, " "),
              },
            })) as NotificationIntent[],
          );
          // people publishes through document-changed → onDocumentChanged
          return (await queueRows([d], a))[0]!;
        },
      );
    }),
);

export const attachDocumentFile = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/documents/:documentId/file" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    documentId: string;
    fileId: string;
  }): Promise<QueueDocumentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      fromPublicId("document", req.documentId);
      fromPublicId("file", req.fileId);
      // NL9: who hears about the new file (update-notices.ts); set only when the write ran.
      let uploaded: {
        documentId: string;
        athleteId: string;
        documentType: string;
        scopePath: string;
        guardianUserIds: string[];
      } | null = null;
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "attachDocumentFile",
          key: req.idempotencyKey,
        },
        async () => {
          const d0 = await withTenant(await getOrm(), a, (em) =>
            em.findOne(DocRow, { id: req.documentId as never }),
          );
          if (!d0) throw coded.notFound("documents_document_not_found", "document not found");
          const x = (await careAthletes([d0.athleteId])).get(d0.athleteId);
          const guardian = !!x?.guardianUserIds.includes(a.userID);
          if (!guardian && !can(a, "documents.manage", d0.scopePath))
            throw coded.notFound("documents_document_not_found", "document not found");
          // Only document uploads (files' `purposes` check): never a safety record or a message.
          await files.attachFiles({
            fileIds: [req.fileId],
            ownerId: req.documentId,
            readers: x?.guardianUserIds ?? [],
            purposes: ["document"],
          });
          const d = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOneOrFail(DocRow, { id: req.documentId as never });
            row.fileId = req.fileId as never;
            // A new copy goes back to the review queue.
            if (row.state === "rejected") row.state = "pending";
            row.rejection = null;
            row.updatedAt = new Date();
            return row;
          });
          await recordAudit(a, a.tenantID, {
            action: "document.file_attached",
            scopePath: d.scopePath,
            target: { type: "document", id: d.id, label: d.type, athleteId: d.athleteId },
            changes: [{ field: "fileId", after: req.fileId, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, d.scopePath, "document", d.id, "update"),
            ),
          );
          uploaded = {
            documentId: d.id as string,
            athleteId: d.athleteId as string,
            documentType: d.type,
            scopePath: d.scopePath,
            guardianUserIds: [...(x?.guardianUserIds ?? [])],
          };
          return (await queueRows([d], a))[0]!;
        },
      );
      await tellUploaded(a, uploaded);
      return out;
    }),
);

/** NL9: a file was put on a document; best effort, after the write (rules: update-notices.ts). */
async function tellUploaded(
  a: Caller,
  u: {
    documentId: string;
    athleteId: string;
    documentType: string;
    scopePath: string;
    guardianUserIds: string[];
  } | null,
): Promise<void> {
  if (!u) return;
  try {
    const byGuardian = u.guardianUserIds.includes(a.userID);
    const reviewerUserIds = byGuardian
      ? (
          await iam.permissionHolders({ permission: "documents.manage", coversPath: u.scopePath })
        ).holders.map((h) => h.userId)
      : [];
    await notify(
      uploadedNotices({
        documentId: u.documentId,
        athleteId: u.athleteId,
        documentType: u.documentType,
        uploadedBy: a.userID,
        guardianUserIds: u.guardianUserIds,
        reviewerUserIds,
        at: new Date().toISOString(),
      }),
    );
  } catch (e) {
    requestLog(log, "documents", a).warn("documents: upload notice not sent", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}
