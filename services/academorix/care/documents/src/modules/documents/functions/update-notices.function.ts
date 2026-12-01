// Academorix file contract:
// Purpose: Pure rules that turn a signature or a file upload into notification intents for the right recipients, with ids and the type key only.
// Boundary: what update-notices.function declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { documentUpdateIntents, type Iso, type NotificationIntent } from "@academorix/domain";

/*
 * A document was signed or a file was uploaded to a document (notification gap NL9). Pure, so the
 * rules are tested on their own; `api.ts` resolves the people and hands the intents over after
 * the write committed (best effort).
 *
 *   signed    the staff member who sent it for signature and the child's other signers (the
 *             co-guardians on the request), never the person who signed.
 *   uploaded  by a guardian: the staff who review documents (holders of `documents.manage` whose
 *             grant covers the record); by staff: the child's guardians. Never the uploader.
 * Recipients are exactly the "Document files" / "E-signatures" PII rows' audience.
 * What it says: "Document signed" / "Document uploaded", the ids and the document's type key.
 * Never the form's title, a label, a file name, a typed name, a signature or a child's name.
 */

export function signedNotices(input: {
  requestId: string;
  athleteId: string;
  requestedBy: string;
  signerUserIds: readonly string[];
  signedBy: string;
  at: Iso;
}): NotificationIntent[] {
  return documentUpdateIntents({
    documentId: input.requestId,
    athleteId: input.athleteId,
    change: "signed",
    recipientUserIds: [input.requestedBy, ...input.signerUserIds].filter(
      (u) => !!u && u !== input.signedBy,
    ),
    at: input.at,
  });
}

export function uploadedNotices(input: {
  documentId: string;
  athleteId: string;
  documentType: string;
  uploadedBy: string;
  guardianUserIds: readonly string[];
  reviewerUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const byGuardian = input.guardianUserIds.includes(input.uploadedBy);
  return documentUpdateIntents({
    documentId: input.documentId,
    athleteId: input.athleteId,
    change: "uploaded",
    documentType: input.documentType,
    recipientUserIds: (byGuardian ? input.reviewerUserIds : input.guardianUserIds).filter(
      (u) => !!u && u !== input.uploadedBy,
    ),
    at: input.at,
  });
}
