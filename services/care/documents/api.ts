import {
  checkCanSign,
  checkReviewDecision,
  dueExpiryReminder,
  effectiveSignatureStatus,
  expiryReminderIntents,
  fillTemplate,
  signatureValidUntil,
  signingCanonical,
  sortReviewQueue,
  validateRejectionReason,
  validateSignature,
  validateTemplate,
  type NotificationIntent,
} from "@academorix/domain";
import { requestLog } from "@academorix/backend-kit/request-log";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { UniqueConstraintViolationException, type EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import log from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { createHash } from "node:crypto";
import { files, iam, notifications, people, safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { authAs } from "../../lib/synthetic-auth";
import { documentChanged, type DocumentChangedV1 } from "../../academy/people/events";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  DocRow,
  RequestRow,
  SignatureRow,
  TemplateRow,
  VersionRow,
  type Doc,
  type Request_,
  type SignatureEntity,
  type Template,
  type Version,
} from "./entities";
import { getOrm } from "./orm";
import { signedNotices, uploadedNotices } from "./update-notices";

/*
 * Documents & e-signature.
 *   - Review queue (`documents.manage`): people's records, read-model style; reject goes through
 *     people (the owner of the record) and tells the family; a new file or an edit puts the
 *     record back in the queue.
 *   - File slots: an uploaded, scanned file (files service) attached to a record by the guardian
 *     or staff; the guardians become its readers.
 *   - Expiry reminders at 30 / 14 / 7 / 0 days, once each (daily cron; `runExpiryReminders`
 *     runs it now for the caller's academy).
 *   - Templates are versioned: saving makes a new version; a signed request keeps its version.
 *   - A signature is immutable: signer, time, typed name, drawn path and the SHA-256 of the exact
 *     text signed (`signingCanonical`); every signature is audited.
 */

type Em = EntityManager;
type Caller = AuthData & { tenantID: string };
const today = () => new Date().toISOString().slice(0, 10);
const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const ACADEMY = "the academy";

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

async function rememberTenant(em: Em, tenantId: string) {
  await em.execute(
    "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
    [fromPublicId("tenant", tenantId)],
  );
}

async function notify(intents: readonly NotificationIntent[], as?: AuthData) {
  if (intents.length === 0) return;
  try {
    await notifications.emitIntents(
      {
        intents: intents.map((i) => ({
          category: i.category,
          kind: i.kind,
          dedupeKey: i.dedupeKey,
          recipientUserId: i.recipientUserId,
          athleteId: i.athleteId ?? null,
          title: i.title,
          body: i.body,
          createdAt: i.createdAt,
          data: i.data as unknown as Record<string, string | number | boolean | null>,
        })),
      },
      as ? { authData: as } : undefined,
    );
  } catch (e) {
    requestLog(log, "documents", as).warn("documents: notification hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

type CareAthlete = Awaited<ReturnType<typeof safety.careContext>>["athletes"][number];

async function careAthletes(ids: string[], as?: AuthData): Promise<Map<string, CareAthlete>> {
  if (ids.length === 0) return new Map();
  const r = await safety.careContext(
    { athleteIds: [...new Set(ids)] },
    as ? { authData: as } : undefined,
  );
  return new Map(r.athletes.map((x) => [x.id, x]));
}

/** A signature request's record scope: its athlete's node; the tenant root when that is unreadable. */
async function requestScope(a: AuthData, athleteId: string): Promise<string> {
  try {
    const k = (await careAthletes([athleteId], a)).get(athleteId);
    if (k?.scopePath) return k.scopePath;
  } catch {
    // fall through to the tenant root: the narrowest audience for a notice with no known node
  }
  return a.grantedPaths[0]?.split(".")[0] ?? "";
}

// --- wire -------------------------------------------------------------------------------------------

export interface QueueDocumentWire {
  id: string;
  athleteId: string;
  athleteName: string;
  type: string;
  typeLabel: string;
  label: string | null;
  expiresOn: string | null;
  daysToExpiry: number | null;
  status: string;
  state: string;
  uploadedByName: string;
  uploadedAt: string;
  rejection: { rejectedBy: string; rejectedAt: string; reason: string } | null;
  rejectedByName: string | null;
  file: {
    id: string;
    name: string;
    mime: string;
    sizeBytes: number;
    sha256: string | null;
    storage: string;
    url: string | null;
    uploadedBy: string;
    uploadedAt: string;
  } | null;
  remindersSent: number[];
  issuedOn: string | null;
  /** "" for a row mirrored before details travelled on the event (filled on its next change). */
  uploadedBy: string;
  verifiedBy: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  fileId: string | null;
  archivedAt: string | null;
  /** The record that replaced this one (people's replace); null while it is current. */
  replacedById: string | null;
  /** "•••• 5678" — the full number stays in people. */
  numberMasked: string | null;
  /** The caller may edit the record (staff with documents.manage; the family until verified). */
  canEdit: boolean;
}

export interface DocumentQueueWire {
  rows: QueueDocumentWire[];
  counts: {
    pending: number;
    rejected: number;
    verified: number;
    expiring: number;
    expired: number;
  };
  canReview: boolean;
}

export interface TemplateWire {
  id: string;
  kind: string;
  title: string;
  body: string;
  version: number;
  validForMonths: number | null;
  requiredForRegistration: boolean;
  status: string;
  updatedBy: string;
  updatedAt: string;
  updatedByName: string;
  stats: { sent: number; signed: number; pending: number };
  canEdit: boolean;
}

export interface TemplateVersionWire {
  version: number;
  title: string;
  body: string;
  validForMonths: number | null;
  requiredForRegistration: boolean;
  createdAt: string;
  /** Requests sent on this version / signed. */
  sent: number;
  signed: number;
}

export interface SignatureWire {
  signerName: string;
  typedName: string;
  drawnSvgPath: string;
  signedAt: string;
  documentHash: string;
}

export interface SignatureRequestWire {
  id: string;
  templateId: string;
  templateVersion: number;
  athleteId: string;
  signerUserIds: string[];
  status: string;
  requestedBy: string;
  requestedAt: string;
  dueOn: string | null;
  declineReason: string | null;
  validUntil: string | null;
  templateTitle: string;
  templateKind: string;
  athleteName: string;
  signerNames: string[];
  requestedByName: string;
  effectiveStatus: string;
  signature: SignatureWire | null;
  signBlocked: string | null;
  canCancel: boolean;
}

export interface SignableDocumentWire extends SignatureRequestWire {
  text: string;
  documentHash: string;
  signerName: { firstName: string; lastName: string } | null;
}

// --- views ------------------------------------------------------------------------------------------

async function fileMeta(ids: string[]) {
  if (ids.length === 0) return new Map<string, QueueDocumentWire["file"]>();
  const r = await files.fileInfo({ fileIds: ids });
  return new Map(
    r.files.map((f) => [
      f.id,
      {
        id: f.id,
        name: f.name,
        mime: f.mime,
        sizeBytes: f.sizeBytes,
        sha256: f.sha256,
        storage: f.storage,
        url: null,
        uploadedBy: f.uploadedBy,
        uploadedAt: f.uploadedAt,
      },
    ]),
  );
}

async function queueRows(docs: Doc[], a?: AuthData): Promise<QueueDocumentWire[]> {
  const meta = await fileMeta(
    docs.map((d) => d.fileId).filter((x): x is NonNullable<typeof x> => !!x),
  );
  const day = today();
  return docs.map((d) => {
    const left = d.expiresOn ? daysBetween(day, d.expiresOn) : null;
    return {
      id: d.id,
      athleteId: d.athleteId,
      athleteName: d.athleteName,
      type: d.type,
      typeLabel: d.type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
      label: d.label ?? null,
      expiresOn: d.expiresOn ?? null,
      daysToExpiry: left,
      status: left === null ? "valid" : left < 0 ? "expired" : left <= 30 ? "expiring" : "valid",
      state: d.state,
      uploadedByName: d.uploadedByName,
      uploadedAt: iso(d.uploadedAt)!,
      rejection: d.rejection
        ? {
            rejectedBy: d.rejection.rejectedBy,
            rejectedAt: d.rejection.rejectedAt,
            reason: d.rejection.reason,
          }
        : null,
      rejectedByName: d.rejection?.rejectedByName ?? null,
      file: d.fileId ? (meta.get(d.fileId) ?? null) : null,
      remindersSent: [...d.remindersSent],
      issuedOn: d.issuedOn ?? null,
      uploadedBy: d.uploadedBy ?? "",
      verifiedBy: d.verifiedBy ?? null,
      verifiedByName: d.verifiedByName ?? null,
      verifiedAt: iso(d.verifiedAt ?? null),
      fileId: d.fileId ?? null,
      archivedAt: d.state === "archived" ? iso(d.updatedAt) : null,
      replacedById: (d.replacedById as string | null) ?? null,
      numberMasked: d.numberMasked ?? null,
      canEdit: a ? can(a, "documents.manage", d.scopePath) || d.state !== "verified" : false,
    };
  });
}

// --- people's records (read model) -------------------------------------------------------------------

/** The optional record details on the event (absent on older messages: keep what we have). */
function detailsOf(msg: DocumentChangedV1) {
  const x = msg.details;
  if (!x) return {};
  return {
    issuedOn: x.issuedOn,
    uploadedBy: x.uploadedBy as never,
    verifiedBy: (x.verifiedBy ?? null) as never,
    verifiedByName: x.verifiedByName,
    verifiedAt: x.verifiedAt ? new Date(x.verifiedAt) : null,
    numberMasked: x.numberMasked,
    replacedById: (x.replacedById ?? null) as never,
  };
}

/** Handler of `documents-records` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onDocumentChanged(msg: DocumentChangedV1): Promise<void> {
  let created = false;
  const orm = await getOrm();
  const apply = () =>
    withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
      created = false;
      await rememberTenant(em, msg.tenantId);
      let d = await em.findOne(DocRow, { id: msg.documentId as never });
      if (msg.state === "deleted") {
        if (d) em.remove(d);
        return;
      }
      if (!d) {
        d = em.create(DocRow, {
          id: msg.documentId as never,
          tenantId: msg.tenantId as never,
          scopePath: msg.scopePath,
          athleteId: msg.athleteId as never,
          athleteName: msg.athleteName,
          type: msg.type,
          label: msg.label,
          expiresOn: msg.expiresOn,
          state: msg.state,
          uploadedByName: msg.uploadedByName,
          uploadedAt: new Date(msg.uploadedAt),
          rejection: null,
          fileId: null,
          remindersSent: [],
          updatedAt: new Date(msg.occurredAt),
          ...detailsOf(msg),
        });
        created = true;
      } else {
        // A new expiry date restarts the reminder ladder.
        if (d.expiresOn !== msg.expiresOn) d.remindersSent = [];
        Object.assign(d, {
          scopePath: msg.scopePath,
          athleteName: msg.athleteName,
          type: msg.type,
          label: msg.label,
          expiresOn: msg.expiresOn,
          state: msg.state,
          updatedAt: new Date(msg.occurredAt),
          ...detailsOf(msg),
        });
        if (msg.state !== "rejected") d.rejection = null;
      }
    });
  // Two deliveries for a new document can race on the insert; the loser re-runs as an update.
  await apply().catch((e: unknown) => {
    if (e instanceof UniqueConstraintViolationException) return apply();
    throw e;
  });
  await announce(
    recordChanged.publish(
      recordChange(
        msg.tenantId,
        msg.scopePath,
        "document",
        msg.documentId,
        msg.state === "deleted" ? "delete" : created ? "create" : "update",
      ),
    ),
  );
}

export const _records = new Subscription(documentChanged, "documents-records", {
  handler: onDocumentChanged,
});

// --- review queue ----------------------------------------------------------------------------------

/**
 * The review queue. `uploadedBy` narrows it to the records one person added (a guardian's
 * Documents tab, 12.28) — a filter inside what the caller may already review, never a wider read.
 */
export const documentQueue = api(
  { expose: true, auth: true, method: "GET", path: "/documents/queue" },
  async (q: {
    state?: Query<string>;
    expiring?: Query<boolean>;
    athleteId?: Query<string>;
    uploadedBy?: Query<string>;
  }): Promise<DocumentQueueWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "documents.manage", null);
      if (q.uploadedBy) fromPublicId("user", q.uploadedBy);
      const docs = await withTenant(await getOrm(), a, (em) =>
        em.find(
          DocRow,
          {
            state: { $ne: "archived" },
            ...(q.athleteId ? { athleteId: q.athleteId as never } : {}),
            ...(q.uploadedBy ? { uploadedBy: q.uploadedBy as never } : {}),
          },
          { limit: 1000 },
        ),
      );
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
    }),
);

export const rejectDocument = api(
  { expose: true, auth: true, method: "PUT", path: "/documents/:documentId/reject" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    documentId: string;
    reason: string;
  }): Promise<QueueDocumentWire> =>
    guard(async () => {
      const a = tenantCaller();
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
            const d = await em.findOneOrFail(DocRow, { id: req.documentId as never });
            d.state = "rejected";
            d.rejection = {
              rejectedBy: a.userID,
              rejectedByName: a.displayName,
              rejectedAt: new Date().toISOString(),
              reason: req.reason.trim(),
            };
            d.updatedAt = new Date();
            return d;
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
  { expose: true, auth: true, method: "PUT", path: "/documents/:documentId/file" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    documentId: string;
    fileId: string;
  }): Promise<QueueDocumentWire> =>
    guard(async () => {
      const a = tenantCaller();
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
            const d = await em.findOneOrFail(DocRow, { id: req.documentId as never });
            d.fileId = req.fileId as never;
            // A new copy goes back to the review queue.
            if (d.state === "rejected") d.state = "pending";
            d.rejection = null;
            d.updatedAt = new Date();
            return d;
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

// --- expiry reminders --------------------------------------------------------------------------------

async function remindTenant(
  tenantId: string,
  as: AuthData,
): Promise<{ sent: number; documents: number }> {
  const intents: NotificationIntent[] = [];
  const docs = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(DocRow, { expiresOn: { $ne: null }, state: { $ne: "archived" } }),
  );
  const kids = await careAthletes(
    docs.map((d) => d.athleteId),
    as,
  );
  let documents = 0;
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    for (const d0 of docs) {
      const d = await em.findOneOrFail(DocRow, { id: d0.id as never });
      const t = dueExpiryReminder(d.expiresOn ?? null, today(), d.remindersSent);
      if (t === null) continue;
      const x = kids.get(d.athleteId);
      d.remindersSent = [...d.remindersSent, t];
      documents++;
      intents.push(
        ...expiryReminderIntents({
          documentId: d.id,
          athleteId: d.athleteId,
          athleteFirstName: x?.firstName ?? d.athleteName.split(" ")[0]!,
          documentLabel: d.label ?? d.type.replace(/_/g, " "),
          expiresOn: d.expiresOn!,
          threshold: t,
          guardianUserIds: x?.guardianUserIds ?? [],
          at: new Date().toISOString(),
        }),
      );
    }
  });
  await notify(intents, as);
  return { sent: intents.length, documents };
}

/** The daily job, run now for the caller's academy (staff). */
export const runExpiryReminders = api(
  { expose: true, auth: true, method: "POST", path: "/documents/reminders/run" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ sent: number; documents: number }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "documents.manage", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "runExpiryReminders",
          key: req.idempotencyKey,
        },
        () => remindTenant(a.tenantID, a),
      );
    }),
);

export const expiryRemindersDaily = api(
  { expose: false, method: "POST", path: "/internal/documents/reminders/daily" },
  async (): Promise<{ tenants: number; sent: number }> => {
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every tenant for the cron
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, sent: 0 };
    for (const r of rows) {
      const tenantId = toPublicId("tenant", r.tenant_id);
      try {
        // No user: the job speaks as the system (tenant from here, never from input).
        const res = await remindTenant(
          tenantId,
          authAs({ tenantID: tenantId, name: "Document reminders" }),
        );
        out.tenants++;
        out.sent += res.sent;
      } catch (e) {
        requestLog(log, "documents", { tenantID: tenantId, activeScopePath: null }).error(
          "document reminders failed for a tenant",
          {
            error: e instanceof Error ? e.message : "unknown",
          },
        );
      }
    }
    return out;
  },
);

export const _expiryReminders = new CronJob("documents-expiry-reminders", {
  title: "Document expiry reminders to guardians (30 / 14 / 7 / 0 days, once each)",
  schedule: "0 6 * * *",
  endpoint: expiryRemindersDaily,
});

// --- templates -----------------------------------------------------------------------------------------

async function templateWire(em: Em, a: Caller, t: Template, v: Version): Promise<TemplateWire> {
  const reqs = await em.find(RequestRow, {
    templateId: t.id as never,
    templateVersion: t.currentVersion,
  });
  return {
    id: t.id,
    kind: t.kind,
    title: v.title,
    body: v.body,
    version: t.currentVersion,
    validForMonths: v.validForMonths ?? null,
    requiredForRegistration: v.requiredForRegistration,
    status: t.status,
    updatedBy: t.updatedBy,
    updatedAt: iso(t.updatedAt)!,
    updatedByName: t.updatedByName,
    stats: {
      sent: reqs.length,
      signed: reqs.filter((r) => r.status === "signed").length,
      pending: reqs.filter((r) => r.status === "pending").length,
    },
    canEdit: can(a, "documents.templates.manage", null),
  };
}

async function versionOf(em: Em, t: Pick<Template, "id">, version: number): Promise<Version> {
  return em.findOneOrFail(VersionRow, { templateId: t.id as never, version });
}

export const documentTemplates = api(
  { expose: true, auth: true, method: "GET", path: "/documents/templates" },
  async (q: { includeArchived?: Query<boolean> }): Promise<{ templates: TemplateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "documents.templates.manage", null) && !can(a, "documents.signatures.send", null))
        throw coded.permissionDenied(
          "documents_missing_permission_documents_templates_manage",
          "missing permission documents.templates.manage",
        );
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(TemplateRow, q.includeArchived ? {} : { status: "active" }, {
          orderBy: { updatedAt: "desc" },
        });
        const out = [];
        for (const t of rows)
          out.push(await templateWire(em, a, t, await versionOf(em, t, t.currentVersion)));
        return { templates: out };
      });
    }),
);

export const saveDocumentTemplate = api(
  { expose: true, auth: true, method: "POST", path: "/documents/templates" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    templateId?: string;
    kind: string;
    title: string;
    body: string;
    validForMonths: number | null;
    requiredForRegistration: boolean;
    status?: string;
  }): Promise<TemplateWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "documents.templates.manage", null);
      const why = validateTemplate(req as never);
      if (why) throw coded.invalidArgument("documents_invalid_argument", why);
      if (req.status && req.status !== "active" && req.status !== "archived")
        throw coded.invalidArgument("documents_unknown_status", "unknown status");
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveDocumentTemplate",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            await rememberTenant(em, a.tenantID);
            let t: Template | null = null;
            if (req.templateId) {
              fromPublicId("documentTemplate", req.templateId);
              t = await em.findOne(TemplateRow, { id: req.templateId as never });
              if (!t) throw coded.notFound("documents_template_not_found", "template not found");
            }
            const now = new Date();
            const prev = t ? await versionOf(em, t, t.currentVersion) : null;
            const changed =
              !prev ||
              prev.title !== req.title.trim() ||
              prev.body !== req.body ||
              (prev.validForMonths ?? null) !== req.validForMonths ||
              prev.requiredForRegistration !== req.requiredForRegistration;
            if (!t)
              t = em.create(TemplateRow, {
                id: newPublicId("documentTemplate") as never,
                tenantId: a.tenantID as never,
                kind: req.kind,
                status: req.status ?? "active",
                currentVersion: 1,
                updatedBy: a.userID as never,
                updatedByName: a.displayName,
                updatedAt: now,
              });
            else {
              if (changed) t.currentVersion += 1;
              Object.assign(t, {
                kind: req.kind,
                status: req.status ?? t.status,
                updatedBy: a.userID,
                updatedByName: a.displayName,
                updatedAt: now,
              });
            }
            // Text changes make a NEW version; requests already sent keep theirs.
            const v = changed
              ? em.create(VersionRow, {
                  templateId: t.id as never,
                  version: t.currentVersion,
                  tenantId: a.tenantID as never,
                  title: req.title.trim(),
                  body: req.body,
                  validForMonths: req.validForMonths,
                  requiredForRegistration: req.requiredForRegistration,
                  createdBy: a.userID as never,
                  createdAt: now,
                })
              : prev!;
            await em.flush();
            const isNew = !req.templateId;
            await recordAudit(a, a.tenantID, {
              action: "document_template.saved",
              scopePath: a.grantedPaths[0] ?? "",
              target: { type: "document_template", id: t.id, label: v.title },
              changes: [
                {
                  field: "version",
                  before: prev ? prev.version : null,
                  after: t.currentVersion,
                  class: "public",
                },
                { field: "status", after: t.status, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return templateWire(em, a, t, v);
          }),
      );
      // Templates are tenant-wide: the notice goes to the tenant root, after the commit.
      await announce(
        recordChanged.publish(
          recordChange(
            a.tenantID,
            a.grantedPaths[0]?.split(".")[0] ?? "",
            "document_template",
            out.id,
            req.templateId ? "update" : "create",
          ),
        ),
      );
      return out;
    }),
);

/** A template's version history, newest first (editors only) — the text each request signed. */
export const documentTemplateVersions = api(
  { expose: true, auth: true, method: "GET", path: "/documents/templates/:id/versions" },
  async ({ id }: { id: string }): Promise<{ versions: TemplateVersionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "documents.templates.manage", null);
      fromPublicId("documentTemplate", id);
      return withTenant(await getOrm(), a, async (em) => {
        const t = await em.findOne(TemplateRow, { id: id as never });
        if (!t) throw coded.notFound("documents_template_not_found", "template not found");
        const versions = await em.find(
          VersionRow,
          { templateId: t.id as never },
          { orderBy: { version: "desc" } },
        );
        const reqs = await em.find(RequestRow, { templateId: t.id as never });
        return {
          versions: versions.map((v) => {
            const mine = reqs.filter((r) => r.templateVersion === v.version);
            return {
              version: v.version,
              title: v.title,
              body: v.body,
              validForMonths: v.validForMonths ?? null,
              requiredForRegistration: v.requiredForRegistration,
              createdAt: iso(v.createdAt)!,
              sent: mine.length,
              signed: mine.filter((r) => r.status === "signed").length,
            };
          }),
        };
      });
    }),
);

// --- signature requests ------------------------------------------------------------------------------

async function requestWire(
  em: Em,
  a: Caller,
  r: Request_,
  names?: Map<string, string>,
): Promise<SignatureRequestWire> {
  const t = await em.findOne(TemplateRow, { id: r.templateId as never });
  const v = await em.findOne(VersionRow, {
    templateId: r.templateId as never,
    version: r.templateVersion,
  });
  const s: SignatureEntity | null = await em.findOne(SignatureRow, { requestId: r.id as never });
  const day = today();
  const effective = effectiveSignatureStatus(
    { status: r.status as never, dueOn: r.dueOn ?? null, validUntil: r.validUntil ?? null },
    day,
  );
  return {
    id: r.id,
    templateId: r.templateId,
    templateVersion: r.templateVersion,
    athleteId: r.athleteId,
    signerUserIds: [...r.signerUserIds],
    status: r.status,
    requestedBy: r.requestedBy,
    requestedAt: iso(r.requestedAt)!,
    dueOn: r.dueOn ?? null,
    declineReason: r.declineReason ?? null,
    validUntil: r.validUntil ?? null,
    templateTitle: v?.title ?? "Form",
    templateKind: t?.kind ?? "consent",
    athleteName: r.athleteName,
    signerNames: r.signerUserIds.map((u) => names?.get(u) ?? "Guardian"),
    requestedByName: r.requestedByName,
    effectiveStatus: effective,
    signature: s
      ? {
          signerName: s.signerName,
          typedName: s.typedName,
          drawnSvgPath: s.drawnSvgPath,
          signedAt: iso(s.signedAt)!,
          documentHash: s.documentHash,
        }
      : null,
    signBlocked: checkCanSign(
      {
        status: effective as never,
        signerUserIds: r.signerUserIds as never,
        dueOn: r.dueOn ?? null,
      },
      a.userID,
      day,
    ),
    canCancel: r.status === "pending" && can(a, "documents.signatures.send", null),
  };
}

export const sendForSignature = api(
  { expose: true, auth: true, method: "POST", path: "/documents/signature-requests" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    templateId: string;
    athleteIds: string[];
    dueOn?: string | null;
  }): Promise<{ sent: SignatureRequestWire[]; skipped: { athleteId: string; reason: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "documents.signatures.send", null);
      fromPublicId("documentTemplate", req.templateId);
      if (req.athleteIds.length === 0 || req.athleteIds.length > 200)
        throw coded.invalidArgument("documents_choose_1_200_athletes", "Choose 1–200 athletes");
      if (req.dueOn && (!/^\d{4}-\d{2}-\d{2}$/.test(req.dueOn) || req.dueOn < today()))
        throw coded.invalidArgument(
          "documents_due_date_must_be_today",
          "The due date must be today or later",
        );
      const kids = await careAthletes(req.athleteIds);
      const intents: NotificationIntent[] = [];
      const notices: ReturnType<typeof recordChange>[] = [];
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendForSignature",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            await rememberTenant(em, a.tenantID);
            const t = await em.findOne(TemplateRow, { id: req.templateId as never });
            if (!t) throw coded.notFound("documents_template_not_found", "template not found");
            if (t.status !== "active")
              throw coded.failedPrecondition(
                "documents_this_form_is_archived",
                "This form is archived",
              );
            const v = await versionOf(em, t, t.currentVersion);
            const sent: Request_[] = [];
            const skipped: { athleteId: string; reason: string }[] = [];
            for (const id of req.athleteIds) {
              const x = kids.get(id);
              if (!x) {
                skipped.push({ athleteId: id, reason: "Athlete not found" });
                continue;
              }
              if (x.guardianUserIds.length === 0 && !(x.athleteUserId && x.age >= 18)) {
                skipped.push({ athleteId: id, reason: "No guardian on record to sign" });
                continue;
              }
              const open = await em.findOne(RequestRow, {
                templateId: t.id as never,
                athleteId: id as never,
                status: "pending",
              });
              if (open) {
                skipped.push({ athleteId: id, reason: "Already waiting for a signature" });
                continue;
              }
              const signers = x.guardianUserIds.length ? x.guardianUserIds : [x.athleteUserId!];
              const r = em.create(RequestRow, {
                id: newPublicId("signatureRequest") as never,
                tenantId: a.tenantID as never,
                templateId: t.id as never,
                templateVersion: t.currentVersion,
                athleteId: id as never,
                athleteName: `${x.firstName} ${x.lastName}`,
                signerUserIds: signers,
                status: "pending",
                requestedBy: a.userID as never,
                requestedByName: a.displayName,
                requestedAt: new Date(),
                dueOn: req.dueOn ?? null,
                declineReason: null,
                validUntil: null,
                updatedAt: new Date(),
              });
              sent.push(r);
              for (const g of signers)
                intents.push({
                  category: "documents",
                  kind: "signature_requested",
                  dedupeKey: `signature_requested:${r.id}:${g}`,
                  recipientUserId: g,
                  athleteId: id,
                  title: `Please sign: ${v.title}`,
                  body: `For ${x.firstName}${req.dueOn ? ` — by ${req.dueOn}` : ""}.`,
                  createdAt: new Date().toISOString(),
                  data: {
                    requestId: r.id,
                    athleteId: id,
                    athleteFirstName: x.firstName,
                    documentLabel: v.title,
                    ...(req.dueOn ? { dueOn: req.dueOn } : {}),
                  },
                } as NotificationIntent);
              await recordAudit(a, a.tenantID, {
                action: "signature_request.sent",
                scopePath: x.scopePath,
                target: { type: "signature_request", id: r.id, label: v.title, athleteId: id },
                changes: [{ field: "templateVersion", after: t.currentVersion, class: "public" }],
                idempotencyKey: req.idempotencyKey,
              });
              notices.push(
                recordChange(a.tenantID, x.scopePath, "signature_request", r.id, "create"),
              );
            }
            await em.flush();
            const views = [];
            for (const r of sent) views.push(await requestWire(em, a, r));
            return { sent: views, skipped };
          }),
      );
      // After the commit, so a rollback never leaves a phantom notice.
      for (const n of notices) await announce(recordChanged.publish(n));
      await notify(intents);
      return out;
    }),
);

/**
 * Staff (`documents.signatures.send`): every request; guardians: the ones addressed to them.
 * `signerUserId` narrows the list to one signer (a guardian's Documents tab, 12.28); a caller
 * who is not staff still reads only the requests addressed to themselves.
 */
export const signatureRequests = api(
  { expose: true, auth: true, method: "GET", path: "/documents/signature-requests" },
  async (q: {
    status?: Query<string>;
    athleteId?: Query<string>;
    templateId?: Query<string>;
    signerUserId?: Query<string>;
  }): Promise<{ requests: SignatureRequestWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const staff = can(a, "documents.signatures.send", null);
      if (q.signerUserId) fromPublicId("user", q.signerUserId);
      return withTenant(await getOrm(), a, async (em) => {
        const where: Record<string, unknown> = {};
        if (q.athleteId) where.athleteId = q.athleteId;
        if (q.templateId) where.templateId = q.templateId;
        const signers = [
          ...new Set([...(staff ? [] : [a.userID]), ...(q.signerUserId ? [q.signerUserId] : [])]),
        ];
        if (signers.length) where.signerUserIds = { $contains: signers };
        const rows = await em.find(RequestRow, where as never, {
          orderBy: { requestedAt: "desc" },
          limit: 500,
        });
        const out = [];
        for (const r of rows) out.push(await requestWire(em, a, r));
        return {
          requests: out.filter(
            (r) => !q.status || q.status === "all" || r.effectiveStatus === q.status,
          ),
        };
      });
    }),
);

async function requestOr404(em: Em, a: Caller, id: string): Promise<Request_> {
  fromPublicId("signatureRequest", id);
  const r = await em.findOne(RequestRow, { id: id as never });
  if (!r || !(r.signerUserIds.includes(a.userID) || can(a, "documents.signatures.send", null)))
    throw coded.notFound("documents_form_not_found", "form not found");
  return r;
}

function splitName(n: string) {
  const parts = n.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") || (parts[0] ?? "") };
}

async function signable(em: Em, a: Caller, r: Request_): Promise<SignableDocumentWire> {
  const v = await versionOf(em, { id: r.templateId as never }, r.templateVersion);
  const text = fillTemplate(v.body, { athlete: r.athleteName.split(" ")[0]!, academy: ACADEMY });
  const signer = r.signerUserIds.includes(a.userID) ? a.userID : (r.signerUserIds[0] ?? a.userID);
  return {
    ...(await requestWire(em, a, r)),
    text,
    documentHash: sha256(
      signingCanonical({
        templateId: r.templateId,
        version: r.templateVersion,
        filledBody: text,
        athleteId: r.athleteId,
        signerUserId: signer,
      }),
    ),
    signerName: r.signerUserIds.includes(a.userID) ? splitName(a.displayName) : null,
  };
}

export const signatureRequest = api(
  { expose: true, auth: true, method: "GET", path: "/documents/signature-requests/:id" },
  async ({ id }: { id: string }): Promise<SignableDocumentWire> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) =>
        signable(em, a, await requestOr404(em, a, id)),
      );
    }),
);

export const signDocument = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/documents/signature-requests/:requestId/sign",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    requestId: string;
    typedName: string;
    drawnSvgPath: string;
    agreed: boolean;
    deviceHint?: string | null;
  }): Promise<SignatureRequestWire> =>
    guard(async () => {
      const a = tenantCaller();
      // NL9: set only when this call signed (never on a replay or an already-signed answer).
      let notices: NotificationIntent[] = [];
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "signDocument",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const r = await requestOr404(em, a, req.requestId);
            if (!can(a, "documents.sign", null) && !r.signerUserIds.includes(a.userID))
              throw coded.permissionDenied(
                "documents_missing_permission_documents_sign",
                "missing permission documents.sign",
              );
            const mine = await em.findOne(SignatureRow, {
              requestId: r.id as never,
              signerUserId: a.userID as never,
              signKey: req.idempotencyKey,
            });
            if (mine) return requestWire(em, a, r);
            const doc = await signable(em, a, r);
            const block = checkCanSign(
              {
                status: doc.effectiveStatus as never,
                signerUserIds: r.signerUserIds as never,
                dueOn: r.dueOn ?? null,
              },
              a.userID,
              today(),
            );
            if (block) throw coded.failedPrecondition("documents_failed_precondition", block);
            const why = validateSignature({
              typedName: req.typedName,
              drawnSvgPath: req.drawnSvgPath,
              signerName: doc.signerName!,
              agreed: req.agreed,
            });
            if (why) throw coded.invalidArgument("documents_invalid_argument", why);
            const v = await versionOf(em, { id: r.templateId as never }, r.templateVersion);
            const signedAt = new Date();
            em.create(SignatureRow, {
              requestId: r.id as never,
              tenantId: a.tenantID as never,
              signerUserId: a.userID as never,
              signerName: a.displayName,
              typedName: req.typedName.trim(),
              drawnSvgPath: req.drawnSvgPath.trim(),
              signedAt,
              documentHash: doc.documentHash,
              deviceHash: req.deviceHint ? sha256(`device:${req.deviceHint}`) : null,
              fileId: null,
              signKey: req.idempotencyKey,
            });
            r.status = "signed";
            r.validUntil = signatureValidUntil(signedAt.toISOString(), v.validForMonths ?? null);
            r.updatedAt = signedAt;
            await em.flush();
            notices = signedNotices({
              requestId: r.id as string,
              athleteId: r.athleteId as string,
              requestedBy: r.requestedBy as string,
              signerUserIds: [...r.signerUserIds],
              signedBy: a.userID,
              at: signedAt.toISOString(),
            });
            await recordAudit(a, a.tenantID, {
              action: "signature_request.signed",
              scopePath: a.grantedPaths[0] ?? "",
              target: {
                type: "signature_request",
                id: r.id,
                label: v.title,
                athleteId: r.athleteId,
              },
              changes: [
                { field: "documentHash", after: doc.documentHash, class: "internal" },
                { field: "templateVersion", after: r.templateVersion, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return requestWire(em, a, r);
          }),
      );
      await announce(
        recordChanged.publish(
          recordChange(
            a.tenantID,
            await requestScope(a, out.athleteId),
            "signature_request",
            out.id,
            "update",
          ),
        ),
      );
      // After the commit, so a rollback never leaves a phantom notice.
      await notify(notices);
      return out;
    }),
);

export const declineSignature = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/documents/signature-requests/:requestId/decline",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    requestId: string;
    reason: string;
  }): Promise<SignatureRequestWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.reason.trim().length < 5)
        throw coded.invalidArgument(
          "documents_tell_academy_why_at_least",
          "Tell the academy why (at least a few words)",
        );
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "declineSignature",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const r = await requestOr404(em, a, req.requestId);
            const block = checkCanSign(
              {
                status: r.status as never,
                signerUserIds: r.signerUserIds as never,
                dueOn: r.dueOn ?? null,
              },
              a.userID,
              today(),
            );
            if (block) throw coded.failedPrecondition("documents_failed_precondition", block);
            r.status = "declined";
            r.declineReason = req.reason.trim();
            r.updatedAt = new Date();
            await recordAudit(a, a.tenantID, {
              action: "signature_request.declined",
              scopePath: a.grantedPaths[0] ?? "",
              target: { type: "signature_request", id: r.id, athleteId: r.athleteId },
              reason: r.declineReason,
              idempotencyKey: req.idempotencyKey,
            });
            return requestWire(em, a, r);
          }),
      );
      await announce(
        recordChanged.publish(
          recordChange(
            a.tenantID,
            await requestScope(a, out.athleteId),
            "signature_request",
            out.id,
            "update",
          ),
        ),
      );
      return out;
    }),
);

export const cancelSignatureRequest = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/documents/signature-requests/:requestId/cancel",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    requestId: string;
  }): Promise<SignatureRequestWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "documents.signatures.send", null);
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelSignatureRequest",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const r = await requestOr404(em, a, req.requestId);
            if (r.status === "signed")
              throw coded.failedPrecondition(
                "documents_signed_form_cannot_be",
                "A signed form can't be withdrawn — it's a record",
              );
            if (r.status === "pending") {
              r.status = "cancelled";
              r.updatedAt = new Date();
              await recordAudit(a, a.tenantID, {
                action: "signature_request.cancelled",
                scopePath: a.grantedPaths[0] ?? "",
                target: { type: "signature_request", id: r.id, athleteId: r.athleteId },
                idempotencyKey: req.idempotencyKey,
              });
            }
            return requestWire(em, a, r);
          }),
      );
      if (out.status === "cancelled")
        await announce(
          recordChanged.publish(
            recordChange(
              a.tenantID,
              await requestScope(a, out.athleteId),
              "signature_request",
              out.id,
              "archive",
            ),
          ),
        );
      return out;
    }),
);

// --- family ------------------------------------------------------------------------------------------

export const myDocuments = api(
  { expose: true, auth: true, method: "GET", path: "/documents/mine" },
  async (): Promise<{
    children: { athleteId: string; name: string; documents: QueueDocumentWire[] }[];
    signatures: SignatureRequestWire[];
    actionCount: number;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const rel = await safety.relations();
      const kids = await careAthletes(rel.childIds);
      return withTenant(await getOrm(), a, async (em) => {
        const docs = rel.childIds.length
          ? await em.find(DocRow, {
              athleteId: { $in: rel.childIds as never[] },
              state: { $ne: "archived" },
            })
          : [];
        const rows = await queueRows(docs, a);
        const reqs = await em.find(
          RequestRow,
          { signerUserIds: { $contains: [a.userID] } },
          { orderBy: { requestedAt: "desc" } },
        );
        const signatures = [];
        for (const r of reqs) signatures.push(await requestWire(em, a, r));
        return {
          children: rel.childIds.map((id) => {
            const x = kids.get(id);
            return {
              athleteId: id,
              name: x ? `${x.firstName} ${x.lastName}` : "Athlete",
              documents: rows.filter((d) => d.athleteId === id),
            };
          }),
          signatures,
          actionCount:
            rows.filter((d) => d.state === "rejected").length +
            signatures.filter((s) => s.signBlocked === null).length,
        };
      });
    }),
);

/**
 * Internal (the weekly family digest, spec 057 V.42): how many forms each guardian still has to
 * sign in one academy — counts only, no titles or children's names.
 */
export const pendingSignatureCountsInternal = api(
  { expose: false, method: "POST", path: "/internal/documents/pending-signatures" },
  async (req: { tenantId: string }): Promise<{ counts: { userId: string; pending: number }[] }> =>
    guard(async () => {
      const day = today();
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.find(RequestRow, { status: "pending" }),
      );
      const by = new Map<string, number>();
      for (const r of rows) {
        const live = effectiveSignatureStatus(
          { status: r.status as never, dueOn: r.dueOn ?? null, validUntil: r.validUntil ?? null },
          day,
        );
        if (live !== "pending") continue;
        for (const u of r.signerUserIds) by.set(u, (by.get(u) ?? 0) + 1);
      }
      return { counts: [...by].map(([userId, pending]) => ({ userId, pending })) };
    }),
);
