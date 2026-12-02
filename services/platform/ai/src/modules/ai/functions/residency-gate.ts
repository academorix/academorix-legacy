import { tryFromPublicId } from "@academorix/db";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { currentRegion } from "../../../../../service-kit/env-config";
import { coded } from "../../../../../service-kit/errors";
import type { AiRoute } from "./bedrock-route-gate.function";
import { engineResidency, type ResidencyVerdict } from "./residency-rule";

/*
 * Data residency in the engine's generate path (ACA-2747, CTO ruling D3 of 29 Nov; threat RS). The
 * I/O side of `engineResidency` (residency-rule.ts, the ONE pure decision): it reads the academy's
 * data region and acts on the answer, so every model call made for an academy meets the same rule,
 * whichever product sent it (Studio AI, the session draft, the venue draft, the site assistant,
 * the assistant, the operator's assist about an academy).
 *
 *   `assertAcademyResidency(a, route)`  `admit` / `admitPriced` (api.ts): `ai.generate`,
 *                                       `ai.stream` and every `ai.step`, after the provider pick
 *                                       and before any credit, limit or provider is touched
 *   `academyResidency(a, route)`        the provider fallback (`fallbackFor`): a route the
 *                                       academy's region doesn't allow is never a fallback
 *   `assertTenantResidency(id, route)`  `ai.generatePlatform` for a call about one academy (the
 *                                       operator's ticket triage, academy health and assistant):
 *                                       no academy session, so the academy is the caller's
 *                                       server-side record, never a request from a client
 *
 * The region is tenancy's answer: for the session's own tenant (`academyDataRegion`, AGENTS.md rule
 * 10), or for the one academy a platform call is about (`tenantSummaries`, the registry). An
 * unreadable answer is `unknown`, which the rule refuses; a failed read is never kept. A successful
 * answer is kept one minute per academy. The check is never behind a flag.
 */

const REGION_TTL_MS = 60_000;
const regionCache = new Map<string, { at: number; region: string }>();

/** Tests: forget the regions kept. */
export function resetResidencyGateCache(): void {
  regionCache.clear();
}

/**
 * The live reads. One object so the Encore tests can stand in for a read with
 * `vi.spyOn(residencyGateReads, "sessionRegion")`; production code never replaces them.
 */
export const residencyGateReads = {
  /** The session's academy's data region (tenancy, for the caller's own tenant). */
  sessionRegion: async (a: AuthData): Promise<string> =>
    (await tenancy.academyDataRegion({ authData: a })).region,
  /** One academy's data region by its id, for a platform call about it (the global registry). */
  tenantRegion: async (tenantId: string): Promise<string> => {
    const { tenants } = await tenancy.tenantSummaries({ ids: [tenantId] });
    return tenants.find((t) => t.id === tenantId)?.dataRegion ?? "unknown";
  },
  /** The region this cell serves. */
  servedRegion: (): string => currentRegion().id,
};

/** A region kept one minute per academy; a failed read answers `unknown` and is not kept. */
async function regionOf(tenantId: string, read: () => Promise<string>): Promise<string> {
  const hit = regionCache.get(tenantId);
  if (hit && Date.now() - hit.at < REGION_TTL_MS) return hit.region;
  try {
    const region = await read();
    regionCache.set(tenantId, { at: Date.now(), region });
    return region;
  } catch {
    return "unknown";
  }
}

const verdictFor = (academyRegion: string, route: AiRoute): ResidencyVerdict =>
  engineResidency({ academyRegion, servedRegion: residencyGateReads.servedRegion(), route });

/** The residency verdict for one model call by the session's academy on `route`. */
export async function academyResidency(
  a: AuthData & { tenantID: string },
  route: AiRoute,
): Promise<ResidencyVerdict> {
  const region = await regionOf(a.tenantID, () => residencyGateReads.sessionRegion(a));
  return verdictFor(region, route);
}

/** Refuse the call (failed_precondition, the rule's code and sentence) unless residency allows it. */
export async function assertAcademyResidency(
  a: AuthData & { tenantID: string },
  route: AiRoute,
): Promise<void> {
  const v = await academyResidency(a, route);
  if (!v.allowed) throw coded.failedPrecondition(v.code, v.message);
}

/**
 * The same for a platform call about one academy (`ai.generatePlatform` with `tenantId`). An id
 * that is not an academy id reads as `unknown`: refused, nothing read or sent.
 */
export async function assertTenantResidency(tenantId: string, route: AiRoute): Promise<void> {
  const region = tryFromPublicId("tenant", tenantId)
    ? await regionOf(tenantId, () => residencyGateReads.tenantRegion(tenantId))
    : "unknown";
  const v = verdictFor(region, route);
  if (!v.allowed) throw coded.failedPrecondition(v.code, v.message);
}
