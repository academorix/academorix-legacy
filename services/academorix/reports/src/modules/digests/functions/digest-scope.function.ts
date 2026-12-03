import { isWithin } from "@academorix/domain";

/*
 * Whose grants a report digest is computed over (ACA-3963). The digest a recipient is SENT covers
 * their own grants (a branch manager's digest only covers their branch). A digest PREVIEW is read
 * by someone else, who needs only `reports.view`: it must never show more than that caller could
 * run themself, so the preview covers the paths both the recipient's AND the caller's grants
 * cover, and carries a CSV only when both may export. Pure, so a test holds the rule without
 * Encore.
 */

/** Anyone holding grants: a recipient's iam-resolved grants or a caller's session grants. */
export interface GrantHolder {
  readonly grantedPaths: readonly string[];
}

/** Whether one of `who`'s grants covers `path` (same rule as `coversPath` in the service kit). */
export const holdsPath = (who: GrantHolder, path: string): boolean =>
  who.grantedPaths.some((g) => isWithin(path, g));

/**
 * The store filter for a digest: the recipient's grants, narrowed to the viewer's when a viewer
 * previews it (`viewer` null = the digest is being sent to the recipient themself).
 */
export function digestCovers(
  recipient: GrantHolder,
  viewer: GrantHolder | null,
): (path: string) => boolean {
  return (path) => holdsPath(recipient, path) && (viewer === null || holdsPath(viewer, path));
}

/**
 * Whether the digest carries the CSV: the schedule asks for it and the recipient may export; on a
 * preview the viewer must be allowed to export too (`viewerExports` null = sending, no viewer).
 */
export function digestCarriesCsv(
  attachCsv: boolean,
  recipientExports: boolean,
  viewerExports: boolean | null,
): boolean {
  return attachCsv && recipientExports && (viewerExports === null || viewerExports);
}

/**
 * The branch words a digest's scope label opens with when its saved report has no branch filter
 * (ACA-3963 follow-up). `null` when the grants the digest was computed over reach every team (the
 * engine's own "All branches"); otherwise the branches of the teams it does cover, so the label of
 * a branch-only recipient's digest, or of a narrower caller's preview, never names the root or
 * another branch. No team in reach: no branch words at all (empty).
 */
export function digestBranchWord(
  whole: boolean,
  covered: Iterable<{ readonly branchName: string }>,
): string | null {
  if (whole) return null;
  return [...new Set([...covered].map((t) => t.branchName))]
    .sort((a, b) => a.localeCompare(b))
    .join(", ");
}
