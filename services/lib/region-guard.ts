import { middleware } from "encore.dev/api";
import { getAuthData } from "~encore/auth";

import { currentRegion } from "./env-config";
import { enforceResidency, residencyDecision, type ResidencyDecision } from "./region-cell";

/*
 * The residency guard (ACA-193): a request whose tenant lives in another data region than the one
 * this cell serves is logged (value-free: region and cell) or, with the platform setting
 * `platform.residency.enforce` on, refused with `tenancy_residency_cross_region`.
 *
 * The tenant comes from the session only. Encore ties every `~encore/clients` call to the service
 * whose file makes it, so the service that mounts the guard passes the two reads from its own file
 * (like `assertApp` in app-gate.ts):
 *
 *   const residency = defineResidencyGuard({
 *     readRegion: () => tenancy.academyDataRegion(),
 *     readEnforce: (tenantId) => settings.tenantValuesInternal({ tenantId, prefix: "platform." }),
 *   });
 *   export default new Service("x", { middlewares: [principalGuard, …, residency.middleware, …] });
 *
 * Both reads are kept for a minute per tenant. When a read fails the guard decides with what it
 * knows: an unreadable region is `unknown` (cross-region) and an unreadable setting is off
 * (report-only), so a settings outage never refuses a request. Mount it in the `residency` phase
 * (`@academorix/backend-kit/middleware-order`): after the principal and read-only guards, before
 * tenant state. It checks exposed, authenticated endpoints; internal calls stay inside the cell.
 */

const TTL_MS = 60_000;

export interface ResidencyReads {
  /** The caller's academy's region (`tenants.data_region`), read with the session's AuthData. */
  readRegion: () => Promise<{ region: string }>;
  /**
   * The academy's effective `platform.*` values, read with the module prefix `platform.` (settings
   * takes one segment only); the guard picks `platform.residency.enforce` from them.
   */
  readEnforce: (tenantId: string) => Promise<{ entries: { key: string; value: unknown }[] }>;
}

export interface ResidencyGuard {
  /** Decide for the current request and act; `enforce` overrides the setting (tests). */
  assertResidency(opts?: { enforce?: boolean }): Promise<ResidencyDecision>;
  /** The middleware for the service's `middlewares` list. */
  middleware: ReturnType<typeof middleware>;
  /** Tests: forget the cached reads. */
  reset(): void;
}

export function defineResidencyGuard(reads: ResidencyReads): ResidencyGuard {
  const regionCache = new Map<string, { at: number; region: string }>();
  const enforceCache = new Map<string, { at: number; on: boolean }>();

  async function tenantRegion(tenantId: string): Promise<string> {
    const hit = regionCache.get(tenantId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.region;
    let region = "unknown";
    try {
      region = (await reads.readRegion()).region;
    } catch {
      // unreadable: `unknown` is cross-region (a log line while off, a refusal while on)
    }
    regionCache.set(tenantId, { at: Date.now(), region });
    return region;
  }

  async function enforceOn(tenantId: string): Promise<boolean> {
    const hit = enforceCache.get(tenantId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
    let on = false;
    try {
      const { entries } = await reads.readEnforce(tenantId);
      on = entries.find((e) => e.key === "platform.residency.enforce")?.value === true;
    } catch {
      on = false;
    }
    enforceCache.set(tenantId, { at: Date.now(), on });
    return on;
  }

  async function assertResidency(opts: { enforce?: boolean } = {}): Promise<ResidencyDecision> {
    const tenantId = getAuthData()?.tenantID ?? null;
    const decision = residencyDecision({
      tenantRegion: tenantId === null ? null : await tenantRegion(tenantId),
      servedRegion: currentRegion().id,
      enforce: tenantId === null ? false : (opts.enforce ?? (await enforceOn(tenantId))),
    });
    return enforceResidency(decision);
  }

  return {
    assertResidency,
    middleware: middleware({ target: { auth: true, expose: true } }, async (req, next) => {
      await assertResidency();
      return next(req);
    }),
    reset: () => {
      regionCache.clear();
      enforceCache.clear();
    },
  };
}
