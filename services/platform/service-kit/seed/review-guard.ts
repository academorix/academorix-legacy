import { appMeta } from "encore.dev";

import { coded } from "../errors";

import { reviewSeedAllowed, seedAllowed } from "./policy";

/*
 * For a service's private demo writer that the App Store review academy also needs
 * (services/platform/service-kit/seed/review-world.ts): admitted wherever the demo world may live, and — in
 * production — only for the review academy's own tenant, as tenancy's registry names it
 * (slug `review`, `is_demo`). Anything else answers not_found, as if the endpoint did not exist.
 *
 * `reviewTenant` is the caller's `() => tenancy.reviewTenant()` (a service-to-service call must
 * be written in the service itself, so Encore can attribute it).
 */
export async function assertDemoSeedAllowedFor(
  tenantId: string,
  reviewTenant: () => Promise<{ tenantId: string | null }>,
): Promise<void> {
  const env = appMeta().environment;
  if (seedAllowed(env, "demo")) return;
  if (reviewSeedAllowed(env)) {
    const review = await reviewTenant();
    if (review.tenantId !== null && review.tenantId === tenantId) return;
  }
  throw coded.notFound("seed_not_available", "not found");
}
