/*
 * The member's scope for onboarding Local Cache keys (spec 045 criterion 2.5): one academy ×
 * one user, so a journey's draft on a shared browser or device never reaches another member
 * or another academy. Console and mobile both build their cache keys from it
 * (`journeyCacheKey(journey, scope)` in `@academorix/api/react`) and clear them at sign-out.
 * Ids only, never a name.
 */

/** `<tenantId>.<userId>`, or null while either is not known yet (no scope = no cache). */
export function journeyScope(
  tenantId: string | null | undefined,
  userId: string | null | undefined,
): string | null {
  return tenantId && userId ? `${tenantId}.${userId}` : null;
}
