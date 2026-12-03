// Academorix file contract:
// Purpose: open action, part of the documents module.
// Boundary: what open.action declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import {
  checkDocumentOpen,
  decodeDocumentOpenNote,
  documentOpenLine,
  isDocumentOpenReason,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { files, safety } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { recordAudit } from "../functions/audit-publish.function";
import { DocRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { OpenedDocumentWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";
import { careAthletes } from "../services/views.service";

/*
 * Opening a child's document (ACA-3225; boards DocumentCheck section 2, RegistrationMapP1 "How
 * sensitive values are shown"): the reason first, then the file. Written by hand: it reads the row,
 * then three other services (safety's care context, the files service's signed link, safety's
 * access log) in an order that decides whether a link is returned at all.
 *
 * The order is fail-closed:
 *   1. the caller may see the document (its child's guardian, or `documents.manage` at the
 *      document's node; anyone else gets not_found, as if it did not exist), the reason is one of
 *      the closed list (and "other" carries a few words), the document has a file. The athlete's
 *      own login is not a reader, at any age: the file's readers are the guardians only
 *      (`attachDocumentFile`), as the PII table says (the child's guardians and `documents.manage`
 *      staff), and an open by the child would leave the guardians no access-log line;
 *   2. the link is signed (`ownedFileUrl`: this document's own clean file, five minutes), which
 *      has no side effect;
 *   3. the family's access log gets its line (safety `recordDocumentAccess`; none when the reader
 *      is the child's guardian), then the audit chain its `record.viewed`. If either
 *      write fails, the call fails and the signed link is dropped: a file never shows unlogged.
 *
 * A GET, like the medical card's reasoned read: it is a read, so a read-only academy may still
 * open a document (a suspended one may not), and it is never cached by the client (`gcTime: 0`).
 * Only the closed-list reason rides in the query string. The "Other reason" note is a staff
 * member's own words, so it travels in the `X-Document-Open-Note` header (percent-encoded UTF-8),
 * never in the URL: URLs reach logs (ACA-3225 p2).
 * With the platform flag `documents.openWithReason` ON, the generic signed download refuses a
 * `document` file to staff, so this is the one way staff open it.
 */
export const openDocument = api(
  {
    expose: true,
    sensitive: true, // the response is a signed link to a child's document: never in a trace
    auth: true,
    method: "GET",
    path: "/documents/:documentId/open",
  },
  async (req: {
    documentId: string;
    /** "checking_upload" | "family_asked" | "other" (`DOCUMENT_OPEN_REASONS`). */
    reason: Query<string>;
    /**
     * A few words; needed with "other", dropped with the other two. A header, never the query
     * string (URLs reach logs): percent-encoded UTF-8 (`encodeDocumentOpenNote`).
     */
    note?: Header<"X-Document-Open-Note">;
  }): Promise<OpenedDocumentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("documents", a.tenantID);
      fromPublicId("document", req.documentId);
      const decoded = decodeDocumentOpenNote(req.note);
      const given = decoded.ok ? decoded.note : undefined;
      const refusal = decoded.ok
        ? checkDocumentOpen(req.reason, given)
        : "Say in a few words why you are opening this document";
      if (refusal || !isDocumentOpenReason(req.reason))
        throw coded.invalidArgument(
          "documents_say_why_you_open_it",
          refusal ?? "Say why you are opening this document",
        );
      const reason = req.reason;
      const note = reason === "other" ? (given ?? null) : null;
      const d = await withTenant(await getOrm(), a, (em) =>
        em.findOne(DocRow, { id: req.documentId as never }),
      );
      if (!d) throw coded.notFound("documents_document_not_found", "document not found");
      const x = (await careAthletes([d.athleteId])).get(d.athleteId);
      // Guardians only, like the file's readers (`attachDocumentFile`); never the athlete's login.
      const guardian = !!x && x.guardianUserIds.includes(a.userID);
      if (!guardian && !can(a, "documents.manage", d.scopePath))
        throw coded.notFound("documents_document_not_found", "document not found");
      if (!d.fileId)
        throw coded.failedPrecondition(
          "documents_document_has_no_file",
          "This document has no file yet",
        );
      // 2. sign (no side effect): only this document's own file, once its scan is clean.
      const signed = await files.ownedFileUrl({
        fileId: d.fileId as string,
        ownerId: d.id as string,
        purpose: "document",
      });
      // 3. the family's line, then the chain; a failure throws and the link is never returned.
      const logged = await safety.recordDocumentAccess({
        athleteId: d.athleteId as string,
        documentType: d.type,
        reason,
        note,
      });
      await recordAudit(a, a.tenantID, {
        action: "record.viewed",
        scopePath: d.scopePath,
        target: { type: "document", id: d.id, label: d.type, athleteId: d.athleteId },
        reason: documentOpenLine(reason, note, d.type),
      });
      return {
        documentId: d.id as string,
        url: signed.url,
        expiresAt: signed.expiresAt,
        loggedForFamily: logged.written > 0,
      };
    }),
);
