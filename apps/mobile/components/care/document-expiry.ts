import type { FamilyDocuments, QueueDocument } from "@academorix/api";

/** Window for the guardian's countdown — matches the server's first reminder (30 days). */
export const EXPIRY_WINDOW_DAYS = 30;

export interface ExpiringDocument {
  doc: QueueDocument;
  childName: string;
}

/**
 * G9 — documents that expire within the window (or already have), soonest first, across
 * all the family's children. Archived records and records without an expiry never count.
 */
export function expiringDocuments(
  family: FamilyDocuments,
  withinDays = EXPIRY_WINDOW_DAYS,
): ExpiringDocument[] {
  return family.children
    .flatMap((c) => c.documents.map((doc) => ({ doc, childName: c.name })))
    .filter(
      ({ doc }) => !doc.archivedAt && doc.daysToExpiry !== null && doc.daysToExpiry <= withinDays,
    )
    .sort((a, b) => a.doc.daysToExpiry! - b.doc.daysToExpiry!);
}
