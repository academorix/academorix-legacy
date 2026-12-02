/*
 * This tab's academy (`ten_…`) when the page's host names one (`<slug>.` or a verified custom domain,
 * resolved by the Bootstrap Config), else null. The web API client sends it as `X-Tenant-Hint` on every
 * request (ADR 0014 §5): the server accepts it only for an academy the caller belongs to and otherwise
 * falls back to the session default, so two tabs can show two academies on one session. A HINT only: the
 * active tenant always comes from the session after a membership check (identity's `switchTenant`).
 *
 * Moved from the console's `lib/remote-config.ts` (ACA-2653 R1), so the console and the Venue app hold
 * the one tab's hint in one place.
 */
let hostAcademy: string | null = null;

/** This tab's academy from its host, for `createWebHttpClient({ tenantHint })`. */
export const hostTenantHint = (): string | null => hostAcademy;

/** The Bootstrap Config answered for the host: remember the academy it names (null = none). */
export function setHostAcademy(id: string | null): void {
  hostAcademy = id;
}
