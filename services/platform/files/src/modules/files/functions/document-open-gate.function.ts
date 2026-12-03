// Academorix file contract:
// Purpose: document-open-gate function, part of the files module.
// Boundary: what document-open-gate.function declares and nothing the rest of the files module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

/*
 * A child's document opens from its record, reason first (ACA-3225, boards DocumentCheck and
 * RegistrationMapP1). Staff open a document through documents' `openDocument`: it asks why,
 * writes the reason to the child's access log and the audit chain, then signs a five-minute link
 * through `ownedFileUrl`. This gate closes the old way round it, the generic signed download
 * (`downloadUrl`): there, a `document` file no longer answers a reader whose only right is the
 * `documents.manage` permission. The readers documents granted when it attached the file (the
 * child's guardians) still open it there. Its uploader does only until the file is attached to a
 * document (the upload's own preview): once attached, a staff uploader is staff like any other
 * and opens it from its record, reason first (ACA-3225 p2); a guardian uploader is a granted
 * reader anyway.
 *
 * Behind the platform flag `documents.openWithReason` (packages/academorix/api/src/core/flags.ts).
 * Only a flag store that answers OFF keeps the old route; ON, the catalogue default served when
 * the store could not be read, or a read that failed, refuses: it fails closed. The pure part; no
 * Encore, no I/O.
 */

/** The platform flag that closes the generic route for staff (read per request). */
export const DOCUMENTS_OPEN_WITH_REASON_FLAG = "documents.openWithReason";

/** The file purpose of a child's document scan. */
export const DOCUMENT_PURPOSE = "document";

/** The flag as files read it: the config answer, or a read that failed. */
export type DocumentOpenFlagRead =
  | { ok: true; on: boolean; source: "store" | "defaults" }
  | { ok: false };

/** The file facts the gate needs. */
export interface DocumentOpenFile {
  purpose: string;
  uploadedBy: string | null;
  readers: readonly string[];
  /** The record the file is attached to (a document's id); null (or absent) until attached. */
  ownerId?: string | null;
}

/**
 * Does the generic route reach this file for this reader without the permission? A granted
 * reader does. The uploader does only while the file is attached to nothing; once attached, the
 * uploader is no reader by uploading alone (a staff uploader opens it from its record, reason
 * first). Nobody else, whatever their permissions.
 */
export function readsWithoutPermission(f: DocumentOpenFile, userId: string): boolean {
  return f.readers.includes(userId) || (f.uploadedBy === userId && f.ownerId == null);
}

/** Does the flag keep the old route open? Only a store's own OFF does. */
export function oldRouteKept(flag: DocumentOpenFlagRead): boolean {
  return flag.ok && flag.source === "store" && !flag.on;
}

/**
 * True when the generic signed download must refuse this reader this file: a child's document,
 * a reader who is not a granted reader (and not the uploader of a file still attached to
 * nothing), and the flag not a stored OFF.
 */
export function documentNeedsItsRecord(
  f: DocumentOpenFile,
  userId: string,
  flag: DocumentOpenFlagRead,
): boolean {
  if (f.purpose !== DOCUMENT_PURPOSE) return false;
  if (readsWithoutPermission(f, userId)) return false;
  return !oldRouteKept(flag);
}
