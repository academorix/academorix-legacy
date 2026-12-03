// Academorix file contract:
// Purpose: owner-signed function, part of the files module.
// Boundary: which attached files the generic signed download (`downloadUrl`) never signs.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

/*
 * ACA-3992 (special category): an injury's scan or photo (`medical_media`) opens only inside
 * medical's own profile read, which asks why (the read-reason gate, ACA-3500), writes
 * `record.viewed` and the family's "Who viewed" line, then signs the file through `ownedFileUrl`
 * for the clinical reader the timeline shows it to. Once medical attached it to a timeline entry,
 * the generic route (`downloadUrl`) signs it for nobody, its uploader and `medical.profile.read`
 * holders included: that route asked no reason and logged no read. Until it is attached, its
 * uploader still reads the upload (its own preview), like every other purpose. The pure part; no
 * Encore, no I/O.
 */

/** Purposes signed only through their owner service once attached (never by `downloadUrl`). */
export const OWNER_SIGNED_ONCE_ATTACHED: ReadonlySet<string> = new Set(["medical_media"]);

/**
 * Whether the generic route refuses this file to everyone: an owner-signed purpose that its
 * owner already attached.
 *
 * @param f - the file's purpose and owner (null / absent while the upload is attached to nothing).
 */
export function signedOnlyByItsOwner(f: { purpose: string; ownerId?: string | null }): boolean {
  return OWNER_SIGNED_ONCE_ATTACHED.has(f.purpose) && f.ownerId != null;
}
