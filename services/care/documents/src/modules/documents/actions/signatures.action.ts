// Academorix file contract:
// Purpose: signatures action, part of the documents module.
// Boundary: what signatures.action declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import {
  checkCanSign,
  signatureValidUntil,
  validateSignature,
  type NotificationIntent,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { ActionContext } from "#lib/kit/action";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  RequestRow,
  SignatureRow,
  TemplateRow,
  type Request_,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { signedNotices } from "../functions/update-notices.function";
import {
  careAthletes,
  notify,
  requestOr404,
  requestScope,
  requestWire,
  rememberTenant,
  sha256,
  signable,
  today,
  versionOf,
} from "../services/views.service";
import type { SignableDocumentWire, SignatureRequestWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";
import { callerName } from "./caller-name";

/*
 * E-signature requests. `signatureRequests` and `signatureRequest` are generated. The four writes
 * (`sendForSignature`, `signDocument`, `declineSignature`, `cancelSignatureRequest`) are written
 * by hand: each publishes its audit line INSIDE the transaction (an e-signature must not exist
 * without its audit line) and announces after the replay, which the generated write order cannot
 * express yet. A signature is immutable: signer, time, typed name, drawn path and the SHA-256 of
 * the exact text signed (`signingCanonical`); every signature is audited.
 */

/** The id check that ran after the permission check and before the connection; returns the id it checked. */
export function prepareSignerFilter(q: { signerUserId?: string }): string | undefined {
  if (q.signerUserId) fromPublicId("user", q.signerUserId);
  return q.signerUserId;
}

export async function signatureRequestsHandler(
  { a, em }: ActionContext,
  q: { status?: string; athleteId?: string; templateId?: string; signerUserId?: string },
  _signerUserId: string | undefined,
): Promise<{ requests: SignatureRequestWire[] }> {
  const staff = can(a, "documents.signatures.send", null);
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
    requests: out.filter((r) => !q.status || q.status === "all" || r.effectiveStatus === q.status),
  };
}

export async function signatureRequestHandler(
  { a, em }: ActionContext,
  req: { id: string },
): Promise<SignableDocumentWire> {
  return signable(em, a, await requestOr404(em, a, req.id));
}

export const sendForSignature = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/documents/signature-requests",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    templateId: string;
    athleteIds: string[];
    dueOn?: string | null;
  }): Promise<{ sent: SignatureRequestWire[]; skipped: { athleteId: string; reason: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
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
                requestedByName: await callerName(a),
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

export const signDocument = api(
  {
    expose: true,
    sensitive: true,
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
      await gate.requireModule("documents", a.tenantID);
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
            // `documents.sign` on the athlete's own node, or a named signer (ACA-2649).
            if (
              !r.signerUserIds.includes(a.userID) &&
              !can(a, "documents.sign", await requestScope(a, String(r.athleteId)))
            )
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
              signerName: await callerName(a),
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
    sensitive: true,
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
      await gate.requireModule("documents", a.tenantID);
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
    sensitive: true,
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
      await gate.requireModule("documents", a.tenantID);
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
