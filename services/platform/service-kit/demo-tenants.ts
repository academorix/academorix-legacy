import { warn } from "encore.dev/log";

/*
 * The academies platform jobs leave out: `tenants.is_demo` in tenancy's registry — the App Store
 * review academy (services/platform/service-kit/seed/review-world.ts), the one fictional academy production
 * holds. Used by the per-tenant crons of other services (commerce billing / dunning / credit
 * expiry, marketing dispatch) so the review academy is never billed, dunned or sent a campaign.
 *
 * `registry` is the caller's `() => tenancy.demoTenantRegistry()` (a service-to-service call is
 * written in the service itself, so Encore can attribute it). The set is kept a few minutes per
 * instance (it changes only when the review academy is refreshed). If tenancy can't be reached
 * the last known set is used, else none: a cron must not stop for every academy over this.
 */

type Registry = () => Promise<{ tenantIds: string[] }>;

const TTL_MS = 5 * 60_000;
let cached: { at: number; ids: ReadonlySet<string> } | null = null;

export async function demoTenantIds(registry: Registry): Promise<ReadonlySet<string>> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.ids;
  try {
    const { tenantIds } = await registry();
    cached = { at: Date.now(), ids: new Set(tenantIds) };
    return cached.ids;
  } catch (e) {
    warn("demo tenant registry unavailable", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return cached?.ids ?? new Set();
  }
}

/** `tenantIds` without the demo academies. */
export async function withoutDemoTenants(
  tenantIds: readonly string[],
  registry: Registry,
): Promise<string[]> {
  const demo = await demoTenantIds(registry);
  return tenantIds.filter((t) => !demo.has(t));
}
