import {
  resolvePermissions,
  type AcademorixGrant,
  type AcademorixPermission,
} from "@academorix/iam";

/*
 * Where a report runs (ACA-4047, CTO 3 Dec, child data). A member's grantedPaths are every node
 * they hold any grant on; a report must cover only the nodes where they hold `reports.view`.
 * A member with reports.view on branch A and only another role on branch B (the front desk, a
 * coach) never sees branch B rows in a report run, its export, its print, a digest or the
 * attendance and drop-out figures. The server decides it from the grants; a client's scope
 * choice never widens it. Pure, so a unit test holds the rule without Encore.
 */

/**
 * The caller's granted paths on which every one of `permissions` holds unconditionally (a grant
 * on an ancestor counts, as it does for `can`). A conditional hold (`own-teams`) never counts.
 * The order of `grantedPaths` is kept; duplicates are dropped.
 */
export function pathsHolding(
  grants: readonly AcademorixGrant[],
  grantedPaths: readonly string[],
  permissions: readonly AcademorixPermission[],
): string[] {
  if (permissions.length === 0) return [];
  return [...new Set(grantedPaths)].filter((path) => {
    const held = resolvePermissions(grants, path);
    return permissions.every((p) => held.has(p));
  });
}
