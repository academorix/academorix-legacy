/**
 * @file owned-files-filter.function.ts
 * @description The row filter `removeOwnedFiles` reads with (files' internal remove of a record's
 * own files). Pure, so the rule is pinned without the Encore runtime.
 *
 * Purpose: keep every existing caller's query exactly as it was. The base filter is the owner, the
 * purpose and, when given, `fileIds`. The two narrowing fields a player card owed purge added
 * (ACA-3979) are AND-only: `keepFileIds` leaves the named files out and `createdBefore` takes only
 * files uploaded no later than that moment. Absent, null or empty, they add nothing, so a staff
 * photo purge, an erasure or any other caller that never sends them reads the same rows as before.
 * Boundary: no database, no clock; the caller validates the ids (`fromPublicId`).
 * Governing contract: Linear ACA-3979 (p5 owed purge, p6 "existing callers unchanged").
 */

/** What `removeOwnedFiles` is asked; only the fields the filter reads. */
export interface OwnedFilesRequest {
  ownerId: string;
  purpose: string;
  fileIds?: string[] | null;
  keepFileIds?: string[] | null;
  createdBefore?: string | null;
}

/** The base filter: exactly the one `removeOwnedFiles` used before the narrowing fields. */
export interface OwnedFilesBase {
  ownerId: string;
  purpose: string;
  id?: { $in: string[] };
}

/** The base filter, or the base AND the narrowing filters when any is given. */
export type OwnedFilesFilter =
  | OwnedFilesBase
  | {
      $and: [OwnedFilesBase, ...({ id: { $nin: string[] } } | { createdAt: { $lte: Date } })[]];
    };

/** Refusal for a `createdBefore` that is not a time (the endpoint answers invalid_argument). */
export class OwnedFilesTimeError extends Error {
  constructor() {
    super("createdBefore must be a time");
  }
}

/**
 * The filter for `req`. With neither `keepFileIds` (non-empty) nor `createdBefore` (non-null) it
 * is the base filter itself, unchanged; otherwise the base AND each given narrowing filter. Throws
 * `OwnedFilesTimeError` for a `createdBefore` that does not parse.
 */
export function ownedFilesFilter(req: OwnedFilesRequest): OwnedFilesFilter {
  const base: OwnedFilesBase = {
    ownerId: req.ownerId,
    purpose: req.purpose,
    ...(req.fileIds ? { id: { $in: req.fileIds } } : {}),
  };
  const narrow: ({ id: { $nin: string[] } } | { createdAt: { $lte: Date } })[] = [];
  if (req.keepFileIds?.length) narrow.push({ id: { $nin: req.keepFileIds } });
  if (req.createdBefore != null) {
    const at = new Date(req.createdBefore);
    if (req.createdBefore === "" || Number.isNaN(at.getTime())) throw new OwnedFilesTimeError();
    narrow.push({ createdAt: { $lte: at } });
  }
  return narrow.length ? { $and: [base, ...narrow] } : base;
}
