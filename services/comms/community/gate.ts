import { APIError } from "encore.dev/api";
import { config } from "~encore/clients";

/*
 * The release gate (spec 055 CD-9): every exposed endpoint refuses while the `community` module
 * is off for the caller's academy, whatever a client shows. The answer is read with the
 * request's own AuthData (catalogue default for the environment, then the operator's
 * overrides) and kept per tenant for 30 seconds; when config can't be reached the module is
 * treated as off.
 */

const TTL_MS = 30_000;
const cache = new Map<string, { on: boolean; at: number }>();

export const MODULE_OFF = "The community isn't switched on for this academy";

export async function communityOn(tenantId: string): Promise<boolean> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
  let on = false;
  try {
    on = (await config.moduleFlag({ key: "community" })).on;
  } catch {
    on = false;
  }
  cache.set(tenantId, { on, at: Date.now() });
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return on;
}

export async function requireCommunity(tenantId: string): Promise<void> {
  if (!(await communityOn(tenantId))) throw APIError.failedPrecondition(MODULE_OFF);
}

/** Tests: drop the cached answers (an operator override changes them). */
export const resetGateCache = () => cache.clear();
