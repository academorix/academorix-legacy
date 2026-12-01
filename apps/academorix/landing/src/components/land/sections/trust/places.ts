/**
 * The places of the residency map, resolved: the content document's words plus what code knows,
 * the geometry and flag (`geo.ts`) and, for a data region of the registry, whether it is live and
 * its cloud region (`@academorix/domain` `data-regions.ts`). Server only.
 */
import { dataRegion } from "@/src/functions/marketing/residency.function";

import type { TrustResidencyMap } from "@/src/constants/marketing/content";

import { FLAG, GEO, midpoint, type FlagCode, type ResolvedPlace } from "./geo";

export type { FlagCode, ResolvedPlace } from "./geo";

/**
 * The places to show, in the document's order. A data region of the registry takes its kind from
 * the registry (live: stored, coming soon: future; a planned one is left out) and fills
 * `{cloudRegion}` in its words.
 */
export function resolvePlaces(map: TrustResidencyMap): ResolvedPlace[] {
  const out: ResolvedPlace[] = [];
  for (const p of map.places) {
    const region = dataRegion(p.key);
    let kind = p.kind;
    let where = p.where;
    let listWhere = p.listWhere;
    let providerRegion = p.providerRegion;
    const code = region?.cloudRegion ?? undefined;
    if (region) {
      if (region.status === "planned") continue;
      kind = region.status === "live" ? "stored" : "future";
      where = where.replace("{cloudRegion}", code ?? "");
      listWhere = listWhere?.replace("{cloudRegion}", code ?? "");
      providerRegion = providerRegion?.replace("{cloudRegion}", code ?? "");
    }
    const geo = GEO[p.key];
    out.push({
      ...p,
      kind,
      where,
      listWhere,
      providerRegion,
      code,
      flag: (region?.country as FlagCode | undefined) ?? FLAG[p.key],
      geo,
      pill:
        geo?.curve && kind === "ai"
          ? geo.pill
            ? { x: geo.pill[0], y: geo.pill[1] }
            : midpoint(geo, geo.curve)
          : undefined,
    });
  }
  return out;
}
