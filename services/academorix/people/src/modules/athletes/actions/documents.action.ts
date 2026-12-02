import {
  DOCUMENT_TYPES,
  isIdentityDocumentType,
  maskDocumentNumber,
  validateDocumentDraft,
  type DocumentDraft,
  type IsoDate,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  guardianOrStaff,
  loadViewer,
  visibleAthlete,
  type Viewer,
} from "../services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { liveAthlete } from "../services/core.service";
import { requireDocumentTypesOn } from "./document-type-gate";
import {
  DocumentRow,
  type Athlete,
  type DocumentEntity,
} from "../../../database/entities/entities";
import { documentChanged } from "../../../infra/topics";
import { gate } from "../../people/functions/gate.function";
import { getOrm } from "../../../database/orm";
import { documentView, today } from "../services/views.service";
import type { DocumentViewWire } from "../../people/functions/wire.function";
import { callerName } from "./caller-name";

/*
 * Document records (passport, ID, medical form …) with expiry and verification. Guardians add
 * records for their own children (`documents.upload`, own-children) and may edit what they
 * added until it's verified; staff with `documents.manage` add, edit, verify and reject. The
 * full number is stored and never returned (masked). The file itself arrives with Documents
 * & Media (`fileId`).
 */

const MAX_REASON = 300;

/**
 * The `identityDocuments` module gate (ACA-2583), by type: adding, editing, replacing, verifying or
 * rejecting a passport, a national / Emirates / GCC ID or a birth certificate
 * (`IDENTITY_DOCUMENT_TYPES`) refuses with `module_off` while the module is off for the academy,
 * whether the record is one already or is becoming one. Every other type is the `documents` module
 * and is never refused here. Archiving and deleting stay open (taking an identity record off file
 * is always allowed), and reads are unchanged: on-file records keep reading back masked, as the
 * clients show them. Creating an athlete (createAthleteFlow: create, quick add, a guest's place)
 * with an identity document among its drafts is refused the same way.
 */
export async function requireIdentityModule(
  tenantId: string,
  ...types: readonly (string | null | undefined)[]
): Promise<void> {
  if (types.some((t) => typeof t === "string" && isIdentityDocumentType(t)))
    await gate.requireModule("identityDocuments", tenantId);
}

/** Tells front-desk's approvals inbox whether the record still needs a check. */
async function publishDocumentChanged(
  tenantId: string,
  d: DocumentEntity,
  athlete: Athlete,
  gone = false,
) {
  const state = gone
    ? "deleted"
    : d.archivedAt
      ? "archived"
      : d.verifiedAt
        ? "verified"
        : d.rejectedAt
          ? "rejected"
          : "pending";
  await documentChanged.publish({
    version: 1,
    dedupeKey: `document-changed:${d.id}:${state}:${d.updatedAt.getTime()}`,
    tenantId,
    scopePath: athlete.scopePath,
    documentId: d.id,
    state,
    athleteId: athlete.id,
    athleteName: `${athlete.firstName} ${athlete.lastName}`,
    type: d.type,
    label: d.label ?? null,
    expiresOn: d.expiresOn ? String(d.expiresOn).slice(0, 10) : null,
    uploadedByName: d.uploadedByName,
    uploadedAt: d.uploadedAt.toISOString(),
    occurredAt: new Date().toISOString(),
    details: {
      issuedOn: d.issuedOn ? String(d.issuedOn).slice(0, 10) : null,
      uploadedBy: d.uploadedBy,
      verifiedBy: d.verifiedBy ?? null,
      verifiedByName: d.verifiedByName ?? null,
      verifiedAt: d.verifiedAt ? new Date(d.verifiedAt).toISOString() : null,
      numberMasked: maskDocumentNumber(d.number ?? null),
      replacedById: (d.replacedById as string | null) ?? null,
    },
  });
  await liveAthlete(tenantId, athlete);
}

async function documentFor(
  em: Parameters<typeof loadViewer>[0],
  v: Viewer,
  id: string,
): Promise<{ d: DocumentEntity; athlete: Athlete }> {
  fromPublicId("document", id);
  const d = await em.findOne(DocumentRow, { id: id as never });
  if (!d) throw coded.notFound("people_document_not_found", "document not found");
  const { athlete } = await visibleAthlete(em, v, d.athleteId);
  return { d, athlete };
}

const docTarget = (d: DocumentEntity) => ({
  type: "document",
  id: d.id,
  label: d.type,
  athleteId: d.athleteId,
});

interface AddDocumentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  type: string;
  label?: string | null;
  number?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

/** `addDocument` — a guardian for their child, or staff (`documents.manage`). */
export const addDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/athletes/:athleteId/documents",
  },
  async (req: AddDocumentRequest): Promise<DocumentViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      await requireIdentityModule(a.tenantID, req.type);
      // ACA-2708 (flag care.safeguardingTypeMinimum): a type the academy switched off is refused.
      await requireDocumentTypesOn(a.tenantID, [req.type]);
      const draft: DocumentDraft = {
        type: req.type as DocumentDraft["type"],
        label: req.label,
        number: req.number,
        issuedOn: req.issuedOn,
        expiresOn: req.expiresOn,
      };
      const why = validateDocumentDraft(draft, today());
      if (why) throw coded.invalidArgument("people_invalid_argument", why);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addDocument",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { view, d, athlete } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { athlete: athleteInner7 } = await visibleAthlete(em, v, req.athleteId);
            guardianOrStaff(v, athleteInner7, "documents.manage", "add documents");
            const now = new Date();
            const doc = em.create(DocumentRow, {
              id: newPublicId("document"),
              tenantId: a.tenantID as never,
              athleteId: athleteInner7.id as never,
              type: draft.type,
              label: draft.label?.trim() || null,
              number: draft.number?.trim() || null,
              issuedOn: draft.issuedOn || null,
              expiresOn: draft.expiresOn || null,
              verifiedBy: null,
              verifiedByName: null,
              verifiedAt: null,
              uploadedBy: a.userID as never,
              uploadedByName: await callerName(a),
              uploadedAt: now,
              fileId: null,
              rejectedBy: null,
              rejectedAt: null,
              rejectionReason: null,
              archivedAt: null,
              replacedById: null,
              updatedAt: now,
            });
            await em.flush();
            return {
              view: documentView(doc, v, athleteInner7.scopePath),
              d: doc,
              athlete: athleteInner7,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "document.added",
            scopePath: athlete.scopePath,
            target: docTarget(d),
            changes: [
              { field: "type", after: d.type, class: "public" },
              { field: "number", after: view.numberMasked, class: "pii" },
              { field: "expiresOn", after: d.expiresOn ?? null, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await publishDocumentChanged(a.tenantID, d, athlete);
          return view;
        },
      );
    }),
);

interface UpdateDocumentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  documentId: string;
  type?: string;
  label?: string | null;
  number?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

/** Editing clears verification (and a rejection: it goes back to the review queue). */
export const updateDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/people/documents/:documentId",
  },
  async (req: UpdateDocumentRequest): Promise<DocumentViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateDocument",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { view, d, athlete, before } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { d: doc, athlete: athleteInner6 } = await documentFor(em, v, req.documentId);
            await requireIdentityModule(a.tenantID, doc.type, req.type);
            // ACA-2708: only a CHANGED type is checked; a record of a switched-off type stays editable.
            await requireDocumentTypesOn(a.tenantID, [req.type !== doc.type ? req.type : null]);
            const own =
              v.childIds.has(doc.athleteId) && doc.uploadedBy === a.userID && !doc.verifiedAt;
            if (!can(a, "documents.manage", athleteInner6.scopePath) && !own)
              throw coded.permissionDenied(
                "people_only_staff_can_change_this_document",
                "only staff can change this document",
              );
            const next: DocumentDraft = {
              type: (req.type ?? doc.type) as DocumentDraft["type"],
              label: req.label !== undefined ? req.label : (doc.label ?? null),
              number: req.number !== undefined ? req.number : (doc.number ?? null),
              issuedOn: req.issuedOn !== undefined ? req.issuedOn : (doc.issuedOn ?? null),
              expiresOn: req.expiresOn !== undefined ? req.expiresOn : (doc.expiresOn ?? null),
            };
            const why = validateDocumentDraft(next, today());
            if (why) throw coded.invalidArgument("people_invalid_argument", why);
            const beforeInner = {
              type: doc.type,
              expiresOn: doc.expiresOn ?? null,
              verified: !!doc.verifiedAt,
            };
            doc.type = next.type;
            doc.label = next.label?.trim() || null;
            doc.number = next.number?.trim() || null;
            doc.issuedOn = next.issuedOn || null;
            doc.expiresOn = next.expiresOn || null;
            doc.verifiedBy = null;
            doc.verifiedByName = null;
            doc.verifiedAt = null;
            doc.rejectedBy = null;
            doc.rejectedAt = null;
            doc.rejectionReason = null;
            doc.updatedAt = new Date();
            await em.flush();
            return {
              view: documentView(doc, v, athleteInner6.scopePath),
              d: doc,
              athlete: athleteInner6,
              before: beforeInner,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "document.updated",
            scopePath: athlete.scopePath,
            target: docTarget(d),
            changes: [
              { field: "type", before: before.type, after: d.type, class: "public" },
              {
                field: "expiresOn",
                before: before.expiresOn,
                after: d.expiresOn ?? null,
                class: "public",
              },
              { field: "verified", before: before.verified, after: false, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await publishDocumentChanged(a.tenantID, d, athlete);
          return view;
        },
      );
    }),
);

interface DocumentActionRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  documentId: string;
}

/** Mark verified (staff). A second call is a no-op. */
export const verifyDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/documents/:documentId/verify",
  },
  async (req: DocumentActionRequest): Promise<DocumentViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "verifyDocument",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { view, d, athlete, changed } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { d: doc, athlete: athleteInner5 } = await documentFor(em, v, req.documentId);
            await requireIdentityModule(a.tenantID, doc.type);
            if (!can(a, "documents.manage", athleteInner5.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_verify_documents",
                "your role can't verify documents",
              );
            const changedInner2 = !doc.verifiedAt;
            if (changedInner2) {
              doc.verifiedBy = a.userID as never;
              doc.verifiedByName = await callerName(a);
              doc.verifiedAt = new Date();
              doc.rejectedBy = null;
              doc.rejectedAt = null;
              doc.rejectionReason = null;
              doc.updatedAt = doc.verifiedAt;
              await em.flush();
            }
            return {
              view: documentView(doc, v, athleteInner5.scopePath),
              d: doc,
              athlete: athleteInner5,
              changed: changedInner2,
            };
          });
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "document.verified",
              scopePath: athlete.scopePath,
              target: docTarget(d),
              changes: [{ field: "verified", before: false, after: true, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          await publishDocumentChanged(a.tenantID, d, athlete);
          return view;
        },
      );
    }),
);

interface RejectDocumentRequest extends DocumentActionRequest {
  reason: string;
}

/** Return the record for a new copy (staff); clears any verification. */
export const rejectDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/documents/:documentId/reject",
  },
  async (req: RejectDocumentRequest): Promise<DocumentViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      const reason = req.reason?.trim() ?? "";
      if (!reason)
        throw coded.invalidArgument(
          "people_say_why_document_is_returned",
          "say why the document is returned",
        );
      if (reason.length > MAX_REASON)
        throw coded.invalidArgument(
          "people_keep_reason_under_characters",
          `keep the reason under ${MAX_REASON} characters`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "rejectDocument",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { view, d, athlete } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { d: doc, athlete: athleteInner4 } = await documentFor(em, v, req.documentId);
            await requireIdentityModule(a.tenantID, doc.type);
            if (!can(a, "documents.manage", athleteInner4.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_review_documents",
                "your role can't review documents",
              );
            const now = new Date();
            doc.verifiedBy = null;
            doc.verifiedByName = null;
            doc.verifiedAt = null;
            doc.rejectedBy = a.userID as never;
            doc.rejectedAt = now;
            doc.rejectionReason = reason;
            doc.updatedAt = now;
            await em.flush();
            return {
              view: documentView(doc, v, athleteInner4.scopePath),
              d: doc,
              athlete: athleteInner4,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "document.rejected",
            scopePath: athlete.scopePath,
            target: docTarget(d),
            changes: [{ field: "rejected", after: true, class: "public" }],
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          await publishDocumentChanged(a.tenantID, d, athlete);
          return view;
        },
      );
    }),
);

interface ArchiveDocumentRequest extends DocumentActionRequest {
  /** true archives, false brings it back. */
  archived: boolean;
}

/** Archive (or restore) a record: it stays in the history but stops counting (staff). */
export const archiveDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/documents/:documentId/archive",
  },
  async (req: ArchiveDocumentRequest): Promise<DocumentViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveDocument",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { view, d, athlete, changed } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { d: doc, athlete: athleteInner3 } = await documentFor(em, v, req.documentId);
            if (!can(a, "documents.manage", athleteInner3.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_archive_documents",
                "your role can't archive documents",
              );
            const changedInner = !!doc.archivedAt !== req.archived;
            if (changedInner) {
              doc.archivedAt = req.archived ? new Date() : null;
              doc.updatedAt = new Date();
              await em.flush();
            }
            return {
              view: documentView(doc, v, athleteInner3.scopePath),
              d: doc,
              athlete: athleteInner3,
              changed: changedInner,
            };
          });
          if (changed) {
            await recordAudit(a, a.tenantID, {
              action: req.archived ? "document.archived" : "document.restored",
              scopePath: athlete.scopePath,
              target: docTarget(d),
              changes: [
                { field: "archived", before: !req.archived, after: req.archived, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await publishDocumentChanged(a.tenantID, d, athlete);
          }
          return view;
        },
      );
    }),
);

interface ReplaceDocumentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  documentId: string;
  /** Defaults to the old record's type / label. */
  type?: string;
  label?: string | null;
  number?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

/**
 * Replace a record with a new copy (spec 056 §12, row 2.62): a new pending record goes to the
 * verification queue, the old one is archived (out of the expired / review counts) and points at
 * it. The old file stays on the old record, readable to `documents.manage`. The scan for the new
 * copy is attached to the returned record afterwards (documents' `PUT /documents/:id/file`).
 * A guardian for their child, or staff.
 */
export const replaceDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/documents/:documentId/replace",
  },
  async (req: ReplaceDocumentRequest): Promise<DocumentViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "replaceDocument",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { view, old, next, athlete } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { d: oldDoc, athlete: athleteInner2 } = await documentFor(em, v, req.documentId);
            await requireIdentityModule(a.tenantID, oldDoc.type, req.type);
            // ACA-2708: a new copy keeps its type; only a copy changed to another type is checked.
            await requireDocumentTypesOn(a.tenantID, [req.type !== oldDoc.type ? req.type : null]);
            guardianOrStaff(v, athleteInner2, "documents.manage", "replace documents");
            if (oldDoc.archivedAt)
              throw coded.failedPrecondition(
                "people_this_document_was_already_replaced",
                "this document was already replaced or archived",
              );
            const draft: DocumentDraft = {
              type: (req.type ?? oldDoc.type) as DocumentDraft["type"],
              label: req.label !== undefined ? req.label : (oldDoc.label ?? null),
              number: req.number ?? null,
              issuedOn: req.issuedOn ?? null,
              expiresOn: req.expiresOn ?? null,
            };
            const why = replacementProblem(draft, today());
            if (why) throw coded.invalidArgument("people_invalid_argument", why);
            const now = new Date();
            const newDoc = em.create(DocumentRow, {
              id: newPublicId("document"),
              tenantId: a.tenantID as never,
              athleteId: athleteInner2.id as never,
              type: draft.type,
              label: draft.label?.trim() || null,
              number: draft.number?.trim() || null,
              issuedOn: draft.issuedOn || null,
              expiresOn: draft.expiresOn || null,
              verifiedBy: null,
              verifiedByName: null,
              verifiedAt: null,
              uploadedBy: a.userID as never,
              uploadedByName: await callerName(a),
              uploadedAt: now,
              fileId: null,
              rejectedBy: null,
              rejectedAt: null,
              rejectionReason: null,
              archivedAt: null,
              replacedById: null,
              updatedAt: now,
            });
            oldDoc.archivedAt = now;
            oldDoc.replacedById = newDoc.id as never;
            oldDoc.updatedAt = now;
            await em.flush();
            return {
              view: documentView(newDoc, v, athleteInner2.scopePath),
              old: oldDoc,
              next: newDoc,
              athlete: athleteInner2,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "document.replaced",
            scopePath: athlete.scopePath,
            target: docTarget(old),
            changes: [
              { field: "replacedById", before: null, after: next.id, class: "public" },
              { field: "type", after: next.type, class: "public" },
              { field: "number", after: view.numberMasked, class: "pii" },
              { field: "expiresOn", after: next.expiresOn ?? null, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          // Old first, so the documents queue drops it before the new copy arrives.
          await publishDocumentChanged(a.tenantID, old, athlete);
          await publishDocumentChanged(a.tenantID, next, athlete);
          return view;
        },
      );
    }),
);

/** A replacement must be a valid draft and, when the type expires, still in date today. */
export function replacementProblem(draft: DocumentDraft, on: IsoDate): string | null {
  const why = validateDocumentDraft(draft, on);
  if (why) return why;
  if (DOCUMENT_TYPES[draft.type]?.expires && (draft.expiresOn ?? "") <= on)
    return "the new copy must be in date";
  return null;
}

/** Delete a record for good: staff, or the guardian who added it until it is verified. */
export const deleteDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/people/documents/:documentId",
  },
  async (req: DocumentActionRequest): Promise<{ deleted: true }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "deleteDocument",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { d, athlete } = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { d: doc, athlete: athleteInner } = await documentFor(em, v, req.documentId);
            const own =
              v.childIds.has(doc.athleteId) && doc.uploadedBy === a.userID && !doc.verifiedAt;
            if (!can(a, "documents.manage", athleteInner.scopePath) && !own)
              throw coded.permissionDenied(
                "people_only_staff_can_delete_this_document",
                "only staff can delete this document",
              );
            em.remove(doc);
            await em.flush();
            return { d: doc, athlete: athleteInner };
          });
          await recordAudit(a, a.tenantID, {
            action: "document.deleted",
            scopePath: athlete.scopePath,
            target: docTarget(d),
            changes: [{ field: "type", before: d.type, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          await publishDocumentChanged(a.tenantID, d, athlete, true);
          return { deleted: true };
        },
      );
    }),
);
