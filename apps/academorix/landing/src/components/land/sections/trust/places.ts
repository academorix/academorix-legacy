/**
 * The places of the residency map, resolved: the content document's words plus what code knows,
 * the geometry and flag (`geo.ts`) and, for a data region of the registry, whether it is live and
 * its cloud region (`@academorix/domain` `data-regions.ts`). Server only.
 *
 * On a build that names an interim hosting entry (ACA-3137, `RESIDENCY_INTERIM_KEY`: `eu-milan`,
 * `eu-paris`) the registry's regions and the hosting place give way to the running place, once, where
 * the first of them stood: its flag (IT, FR) and pin, never the UAE's or Doha's, with its words from
 * the `residency` locale namespace; and `resolveRegionDisplay` is the owner's region display (the
 * running region Active (temporary), the UAE, Bahrain and Saudi Arabia Paused). Without one, every
 * place is exactly as before and there is no display.
 */
import type { InterimRegion, ResidencyWordKey, ResidencyWords } from "@academorix/domain";

import { RESIDENCY_INTERIM_KEY } from "@/src/constants/marketing/regions/interim.constant";
import {
  hostedDataRegion,
  interimRegion,
  residencyDisplay,
  residencyWord,
} from "@/src/functions/marketing/residency.function";

import type { TrustPlace, TrustResidencyMap } from "@/src/constants/marketing/content";

import { FLAG, GEO, HOSTING_PLACES, midpoint, type FlagCode, type ResolvedPlace } from "./geo";

export type { FlagCode, ResolvedPlace } from "./geo";

/** Which build and words to resolve with (tests pass them; the page uses the build's key). */
export interface ResolveOptions {
  /** The interim entry the build names; the build value when left out. */
  readonly interimKey?: string;
  /** The `residency` namespace's words in the page's language. */
  readonly words?: ResidencyWords | null;
  /** English, for any word the language does not have yet. */
  readonly english?: ResidencyWords | null;
}

/** The words of an interim row, by its display keys. */
function interimWords(active: InterimRegion, opts: ResolveOptions) {
  const row = residencyDisplay(active)![0]!;
  const say = (k: ResidencyWordKey) => residencyWord(k, opts.words, opts.english);
  const city = `city.${row.labelKey.slice("region.".length)}` as ResidencyWordKey;
  return { label: say(row.labelKey), city: say(city), status: say(row.statusKey) };
}

/** The running interim place, in place of the document's `from` (its role and happens kept). */
function interimPlace(
  active: InterimRegion,
  from: TrustPlace | undefined,
  opts: ResolveOptions,
): ResolvedPlace {
  const w = interimWords(active, opts);
  const where = `${w.label} (${active.cloudRegion})`;
  const country = active.hosting.country;
  return {
    key: active.key,
    kind: "stored",
    name: w.label,
    short: w.city,
    role: from?.role,
    chip: w.status,
    happens: from?.happens,
    where,
    listWhere: where,
    providerRegion: where,
    points: [],
    code: active.cloudRegion,
    flag: (FLAG[active.key] ?? (country as FlagCode | undefined)) as FlagCode | undefined,
    geo: GEO[active.key],
  };
}

/**
 * The places to show, in the document's order. A data region of the registry takes its kind from
 * the registry (live: stored, coming soon: future; a planned one is left out) and fills
 * `{cloudRegion}` in its words.
 */
export function resolvePlaces(map: TrustResidencyMap, opts: ResolveOptions = {}): ResolvedPlace[] {
  const interimKey = opts.interimKey ?? RESIDENCY_INTERIM_KEY;
  const active = interimRegion(interimKey);
  const out: ResolvedPlace[] = [];
  let placed = false;
  for (const p of map.places) {
    // ACA-3137: on interim hosting the build names the entry and the cloud region is the true one.
    const region = hostedDataRegion(p.key, interimKey);
    if (active && (region || Object.hasOwn(HOSTING_PLACES, p.key))) {
      // The registry's regions and the hosting place give way to the running place, once.
      if (!placed) out.push(interimPlace(active, p, opts));
      placed = true;
      continue;
    }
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
  if (active && !placed) out.unshift(interimPlace(active, undefined, opts));
  return out;
}

/** One row of the region display as /trust draws it. */
export interface RegionDisplayItem {
  readonly key: string;
  readonly status: "active" | "paused";
  readonly temporary: boolean;
  readonly flag: FlagCode | undefined;
  readonly label: string;
  readonly statusText: string;
}

/**
 * The owner's region display on an interim build (ACA-3137 wave h2): the running region Active
 * (temporary), then the UAE, Bahrain and Saudi Arabia, Paused due to current circumstances, with the
 * list's title; null on a build that names no interim entry (the default page is unchanged).
 */
export function resolveRegionDisplay(
  opts: ResolveOptions = {},
): { readonly title: string; readonly rows: readonly RegionDisplayItem[] } | null {
  const rows = residencyDisplay(interimRegion(opts.interimKey ?? RESIDENCY_INTERIM_KEY));
  if (!rows) return null;
  const say = (k: ResidencyWordKey) => residencyWord(k, opts.words, opts.english);
  return {
    title: say("list.title"),
    rows: rows.map((r) => ({
      key: r.key,
      status: r.status,
      temporary: r.temporary,
      flag: r.country as FlagCode,
      label: say(r.labelKey),
      statusText: say(r.statusKey),
    })),
  };
}
