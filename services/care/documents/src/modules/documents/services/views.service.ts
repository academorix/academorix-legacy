// Academorix file contract:
// Purpose: views service, part of the documents module.
// Boundary: what views.service declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import {
  checkCanSign,
  effectiveSignatureStatus,
  fillTemplate,
  signingCanonical,
  type NotificationIntent,
} from "@academorix/domain";
import { requestLog } from "@academorix/backend-kit/request-log";
import { fromPublicId } from "@academorix/db";
import log from "encore.dev/log";
import { createHash } from "node:crypto";
import { files, notifications, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can } from "#lib/authz";
import { coded } from "#lib/errors";
import type { Caller, Em } from "#lib/kit/action";
import {
  RequestRow,
  SignatureRow,
  TemplateRow,
  VersionRow,
  type Doc,
  type Request_,
  type SignatureEntity,
  type Template,
  type Version,
} from "../../../database/entities/entities";
import type {
  QueueDocumentWire,
  SignableDocumentWire,
  SignatureRequestWire,
  TemplateWire,
} from "../functions/wire.function";
import { callerName } from "../actions/caller-name";

/*
 * What the handlers of this service share: the cross-service helpers (care context, notification
 * hand-off, files info), the wire builders and the signature-request reads. Moved here unchanged
 * from api.ts; the shapes themselves are in wire.ts.
 */

export const today = () => new Date().toISOString().slice(0, 10);
export const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const ACADEMY = "the academy";

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export async function rememberTenant(em: Em, tenantId: string) {
  await em.execute(
    "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
    [fromPublicId("tenant", tenantId)],
  );
}

export async function notify(intents: readonly NotificationIntent[], as?: AuthData) {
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

export type CareAthlete = Awaited<ReturnType<typeof safety.careContext>>["athletes"][number];

export async function careAthletes(
  ids: string[],
  as?: AuthData,
): Promise<Map<string, CareAthlete>> {
  if (ids.length === 0) return new Map();
  const r = await safety.careContext(
    { athleteIds: [...new Set(ids)] },
    as ? { authData: as } : undefined,
  );
  return new Map(r.athletes.map((x) => [x.id, x]));
}

/** A signature request's record scope: its athlete's node; the tenant root when that is unreadable. */
export async function requestScope(a: AuthData, athleteId: string): Promise<string> {
  try {
    const k = (await careAthletes([athleteId], a)).get(athleteId);
    if (k?.scopePath) return k.scopePath;
  } catch {
    // fall through to the tenant root: the narrowest audience for a notice with no known node
  }
  return a.grantedPaths[0]?.split(".")[0] ?? "";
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

export async function queueRows(docs: Doc[], a?: AuthData): Promise<QueueDocumentWire[]> {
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

// --- templates -----------------------------------------------------------------------------------------

export async function templateWire(
  em: Em,
  a: Caller,
  t: Template,
  v: Version,
): Promise<TemplateWire> {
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

export async function versionOf(
  em: Em,
  t: Pick<Template, "id">,
  version: number,
): Promise<Version> {
  return em.findOneOrFail(VersionRow, { templateId: t.id as never, version });
}

// --- signature requests ------------------------------------------------------------------------------

export async function requestWire(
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

export async function requestOr404(em: Em, a: Caller, id: string): Promise<Request_> {
  fromPublicId("signatureRequest", id);
  const r = await em.findOne(RequestRow, { id: id as never });
  const notFound = () => coded.notFound("documents_form_not_found", "form not found");
  if (!r) throw notFound();
  if (r.signerUserIds.includes(a.userID)) return r;
  // Staff: `documents.signatures.send` on the athlete's own node (ACA-2649), so a grant on one
  // branch neither reads nor changes another branch's requests; outside it, not found.
  if (!can(a, "documents.signatures.send", await requestScope(a, String(r.athleteId))))
    throw notFound();
  return r;
}

function splitName(n: string) {
  const parts = n.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") || (parts[0] ?? "") };
}

export async function signable(em: Em, a: Caller, r: Request_): Promise<SignableDocumentWire> {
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
    signerName: r.signerUserIds.includes(a.userID) ? splitName(await callerName(a)) : null,
  };
}
