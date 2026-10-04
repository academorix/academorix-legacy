import log from "encore.dev/log";

/*
 * INTEGRATION(seed): the per-tenant sample-data engine.
 *
 * The seed work (another agent) builds it per `docs/staging.md` → "Plan: per-tenant sample
 * data":
 *
 *   seedSampleTenant({ tenantId, size: "none" | "minimal" | "full" })
 *     reuses the demo-world area seeds against the founder's existing tenant, records every row
 *     it creates in each service's `sample_records` registry.
 *   removeSampleData({ tenantId })
 *     fans out to each service's private `purgeSample`, children before parents.
 *
 * Both are expected on tenancy's internal client. Until they land on main, this stub keeps the
 * same signatures and reports zero rows, so the wizard, the banner and the removal flow work end
 * to end. At merge: replace the bodies with
 *
 *   import { tenancy } from "~encore/clients";
 *   return tenancy.seedSampleTenant({ tenantId, size });
 *   return tenancy.removeSampleData({ tenantId });
 *
 * and delete `SAMPLE_ENGINE_STUB`.
 */

export type EngineSize = "none" | "minimal" | "full";

export interface SampleEngineResult {
  /** Rows created (or removed) per entity, e.g. `{ athletes: 25, teams: 2 }`. */
  counts: Record<string, number>;
}

/** True while the stub is in place: the API reports it so the UI can say data is on its way. */
export const SAMPLE_ENGINE_STUB = true;

export async function seedSampleTenant(input: {
  tenantId: string;
  size: EngineSize;
}): Promise<SampleEngineResult> {
  log.info("onboarding: sample engine stub (seed)", { size: input.size });
  return { counts: {} };
}

export async function removeSampleData(_input: { tenantId: string }): Promise<SampleEngineResult> {
  log.info("onboarding: sample engine stub (remove)");
  return { counts: {} };
}
