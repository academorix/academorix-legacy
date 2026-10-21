/*
 * Spec 054 B7 (Req 9.3): a signed-in console opened with `?workspace=<slug>` (the phone's
 * "Open in console"). The slug is a HINT: it is matched only against the caller's own
 * memberships, and the switch itself is `identity.switchTenant`, which the server re-checks.
 * A slug that is not one of the caller's academies is ignored without a word, so the link
 * never tells whether that academy exists.
 */

/** The query param. While it is in the URL a switch is still being offered, so record links wait. */
export const WORKSPACE_HINT = "workspace";

export interface HintMembership {
  tenant: { id: string; slug: string; name: string };
}

/** The academy to offer a switch to, or null (no hint, already active, or not a member). */
export function hintSwitchTarget<M extends HintMembership>(
  hint: string | null,
  memberships: readonly M[],
  activeTenantId: string | null,
): M["tenant"] | null {
  const slug = hint?.trim().toLowerCase();
  if (!slug) return null;
  const m = memberships.find((x) => x.tenant.slug.toLowerCase() === slug);
  return m && m.tenant.id !== activeTenantId ? m.tenant : null;
}

/** The search string with the hint removed (the path and every other param are kept). */
export function withoutWorkspaceHint(search: string): URLSearchParams {
  const p = new URLSearchParams(search);
  p.delete(WORKSPACE_HINT);
  return p;
}
