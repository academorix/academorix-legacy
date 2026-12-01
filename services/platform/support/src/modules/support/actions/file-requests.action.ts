import { fromPublicId, newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { files } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { authAs } from "#lib/synthetic-auth";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { SupportTicketMessageRow, SupportTicketRow } from "../../../database/entities/entities";
import {
  askRefusal,
  fileRequestWire,
  lockedFileRequest,
  openFileRequestCount,
  sendRefusal,
  SUPPORT_FILE_PURPOSE,
  type FileRequestStatus,
} from "../services/file-request-store.service";
import { getOrm } from "../../../database/orm";
import { refuseInsideSession, rootPathOf } from "../functions/policy.function";
import { statusAfterMessage, validMessage } from "../../help_desk/functions/ticket-policy.function";
import {
  announceTicket,
  notifyReply,
  privilegedTicket,
  requireActOnTicket,
  requireSupportOperator,
  visibleTicket,
} from "./tickets.action";
import { logOperatorActionQuietly } from "../../operator_roster/services/trail.service";
import type { SupportFileRequestWire, SupportTicketMessageWire } from "../functions/wire.function";
import { callerName } from "./caller-name";

/*
 * Staff-initiated file requests inside a support case (ACA-949).
 *
 *   POST /support/operator/tickets/:id/file-requests        an operator asks for a file: their
 *        message (the ask, in the thread like a reply) + one open request; the ticket waits on
 *        the member, who gets the reply notice (the request id, never the text)
 *   POST /support/tickets/:id/file-requests/:requestId/send  the member sends the file they
 *        uploaded for it (purpose `support_file`: a private slot through a single-use signed
 *        upload URL, never a public link); files attaches it to the request
 *   GET  /support/operator/tickets/:id/file-requests/:requestId/file   a five-minute signed link
 *        to the sent file, for the operator (signed by files as the academy, for this request and
 *        purpose only); on the operator trail
 *
 * Who: the operator side is roster `support` (requireSupportOperator, anyone else not_found); the
 * member side is the ticket's filer, or for another member's ticket settings.tenant.edit at the
 * academy root (requireActOnTicket, ACA-2451: seeing the ticket is not enough), academy from
 * AuthData. Audit and trail carry ids only: request, ticket and file ids, never a file name
 * or the text of the ask.
 */

const NOT_FOUND = () => coded.notFound("support_file_request_not_found", "file request not found");

function requestUuid(id: string): string {
  const u = tryFromPublicId("supportFileRequest", id);
  if (!u) throw NOT_FOUND();
  return u;
}

export interface FileRequestAskWire {
  message: SupportTicketMessageWire;
  request: SupportFileRequestWire;
}

export const operatorRequestFile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tickets/:id/file-requests",
  },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
    /** What to send and why (the operator's words, shown in the thread). */
    body: string;
  }): Promise<FileRequestAskWire> =>
    guard(async () => {
      const a = await requireSupportOperator();
      const msg = validMessage(req.body, []);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `operatorRequestFile:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const t = await privilegedTicket(req.id);
          const messageId = newPublicId("supportTicketMessage");
          const requestId = newPublicId("supportFileRequest");
          const now = new Date();
          await withTenant(await getOrm(), { tenantID: t.tenantId }, async (em) => {
            const refused = askRefusal({
              ticketStatus: t.status,
              openRequests: await openFileRequestCount(em, t.id),
            });
            if (refused === "ticket_closed")
              throw coded.failedPrecondition(
                "support_file_request_ticket_closed",
                "This request is closed",
              );
            if (refused === "too_many_open")
              throw coded.failedPrecondition(
                "support_file_request_too_many_open",
                "This request already waits for several files",
              );
            em.create(SupportTicketMessageRow, {
              id: messageId as never,
              tenantId: t.tenantId as never,
              ticketId: t.id as never,
              authorKind: "operator",
              authorUserId: a.userID as never,
              authorName: await callerName(a),
              body: msg.body,
              fileRefs: [],
              createdAt: now,
            });
            await em.flush();
            await em.execute(
              `INSERT INTO support_file_requests
                 (id, tenant_id, ticket_id, message_id, requested_by, status, created_at)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, 'open', ?)`,
              [
                fromPublicId("supportFileRequest", requestId),
                fromPublicId("tenant", t.tenantId),
                fromPublicId("supportTicket", t.id),
                fromPublicId("supportTicketMessage", messageId),
                fromPublicId("user", a.userID),
                now,
              ],
            );
            await em.nativeUpdate(
              SupportTicketRow,
              { id: t.id as never },
              {
                status: statusAfterMessage(t.status, "operator"),
                updatedAt: now,
                assigneeUserId: a.userID as never,
              },
            );
          });
          await recordAudit(a, t.tenantId, {
            action: "support_ticket.file_requested",
            scopePath: "",
            target: { type: "support_ticket", id: t.id },
            // Ids only: never the text of the ask.
            changes: [{ field: "fileRequest", after: requestId, class: "public" }],
            idempotencyKey: req.idempotencyKey,
            dedupeKey: `support-file-request:${requestId}:requested`,
          });
          await logOperatorActionQuietly(
            a,
            t.tenantId,
            "support_ticket.file_requested",
            `Asked for a file on ${t.id} (${requestId})`,
          );
          await notifyReply(t, messageId);
          const status: FileRequestStatus = "open";
          return {
            message: {
              id: messageId,
              authorKind: "operator" as const,
              authorName: await callerName(a),
              body: msg.body,
              fileRefs: [],
              createdAt: now.toISOString(),
            },
            request: {
              id: requestId,
              messageId,
              status,
              fileId: null,
              createdAt: now.toISOString(),
              sentAt: null,
            },
          };
        },
      );
    }),
);

export const sendRequestedFile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/tickets/:id/file-requests/:requestId/send",
  },
  async (req: {
    id: string;
    requestId: string;
    idempotencyKey: Header<"Idempotency-Key">;
    /** The `fil_…` the member uploaded for it (purpose `support_file`, their own upload). */
    fileId: string;
  }): Promise<SupportFileRequestWire> =>
    guard(async () => {
      const a = tenantCaller();
      refuseInsideSession(a);
      const ruuid = requestUuid(req.requestId);
      const fileUuid = tryFromPublicId("file", req.fileId);
      if (!fileUuid)
        throw coded.invalidArgument("support_file_request_needs_file", "choose a file to send");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `sendRequestedFile:${a.userID}:${req.requestId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const t = await visibleTicket(em, a, req.id);
            // Sending into another member's ticket is acting on it (ACA-2451): the filer always may.
            requireActOnTicket(a, t);
            const row = await lockedFileRequest(em, t.id, ruuid);
            if (!row) throw NOT_FOUND();
            const refused = sendRefusal({
              requestStatus: row.status === "sent" ? "sent" : "open",
              ticketStatus: t.status,
            });
            if (refused === "ticket_closed")
              throw coded.failedPrecondition(
                "support_file_request_ticket_closed",
                "This request is closed",
              );
            if (refused === "already_sent")
              throw coded.failedPrecondition(
                "support_file_request_already_sent",
                "A file was already sent for this",
              );
            // files checks the uploader (the caller), the purpose and the scan; attached to this
            // request it is signed for support only through it (ownedFileUrl, owner + purpose).
            await files.attachFiles({
              fileIds: [req.fileId],
              ownerId: req.requestId,
              readers: [],
              purposes: [SUPPORT_FILE_PURPOSE],
            });
            const [sent] = await em.execute<
              {
                id: string;
                message_id: string;
                status: string;
                file_id: string | null;
                created_at: Date;
                sent_at: Date | null;
              }[]
            >(
              `UPDATE support_file_requests
                  SET status = 'sent', file_id = ?::uuid, sent_by = ?::uuid, sent_at = ?
                WHERE id = ?::uuid
              RETURNING id, message_id, status, file_id, created_at, sent_at`,
              [fileUuid, fromPublicId("user", a.userID), now, ruuid],
            );
            await em.nativeUpdate(
              SupportTicketRow,
              { id: t.id as never },
              { status: statusAfterMessage(t.status, "member"), updatedAt: now },
            );
            return { t, wire: fileRequestWire(sent!) };
          });
          await recordAudit(a, a.tenantID!, {
            action: "support_ticket.file_sent",
            scopePath: rootPathOf(a.grantedPaths) ?? "",
            target: { type: "support_ticket", id: out.t.id },
            // Ids only: never the file's name.
            changes: [
              { field: "fileRequest", after: req.requestId, class: "public" },
              { field: "file", after: req.fileId, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
            dedupeKey: `support-file-request:${req.requestId}:sent`,
          });
          await announceTicket(a, out.t.id);
          return out.wire;
        },
      );
    }),
);

export const operatorRequestedFile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/tickets/:id/file-requests/:requestId/file",
  },
  async (req: { id: string; requestId: string }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = await requireSupportOperator();
      const ruuid = requestUuid(req.requestId);
      const t = await privilegedTicket(req.id);
      const row = await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
        lockedFileRequest(em, t.id, ruuid),
      );
      if (!row || row.status !== "sent" || !row.file_id) throw NOT_FOUND();
      const fileId = fileRequestWire(row).fileId!;
      // Signed as the academy, for this request and purpose only (files checks owner + purpose
      // and the scan); never a public URL.
      const link = await files.ownedFileUrl(
        { fileId, ownerId: req.requestId, purpose: SUPPORT_FILE_PURPOSE },
        { authData: authAs({ tenantID: t.tenantId, name: "Academorix support" }) },
      );
      await logOperatorActionQuietly(
        a,
        t.tenantId,
        "support_ticket.file_opened",
        `Opened the file sent for ${req.requestId} on ${t.id}`,
      );
      return link;
    }),
);
