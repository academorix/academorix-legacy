/**
 * The places of the residency map, resolved: the content document's words plus what code knows,
 * the geometry and flag (`geo.ts`) and, for a data region of the registry, whether it is live and
 * its cloud region (`@academorix/domain` `data-regions.ts`). Server only.
 *
 * Where data is served from NOW is read at request time (ACA-3137 wave h3: the API's public
 * `GET /platform/residency`, ISR five minutes, `residency-status.function.ts`), as a `ResidencyView`:
 * - `interim` (the API names Milan or Paris): the registry's regions and the hosting place give way to
 *   the running place, once, where the first of them stood: its flag (IT, FR) and pin, never the UAE's
 *   or Doha's, with its words from the `residency` locale namespace; `resolveRegionDisplay` is the
 *   owner's region display (the running region Active (temporary), the UAE, Bahrain and Saudi Arabia
 *   Paused);
 * - `registry` (the API answers with the cell's own region, not temporary): every place exactly as
 *   before, no display;
 * - `unknown` (the API can't be reached or answers anything else; also the default when no view is
 *   given): the registry's regions and the hosting place are left out (no place can be vouched for,
 *   so never a Gulf region as active) and `resolveResidencyFallback` gives the always-true words.
 */
import type { InterimRegion, ResidencyWordKey, ResidencyWords } from "@academorix/domain";

import {
  dataRegion,
  residencyDisplay,
  residencyWord,
} from "@/src/functions/marketing/residency.function";
import type { ResidencyView } from "@/src/functions/marketing/residency-status.function";

import type { TrustPlace, TrustResidencyMap } from "@/src/constants/marketing/content";

import { FLAG, GEO, HOSTING_PLACES, midpoint, type FlagCode, type ResolvedPlace } from "./geo";

export type { FlagCode, ResolvedPlace } from "./geo";

/** Which answer and words to resolve with (the page reads the view at request time). */
export interface ResolveOptions {
  /** Where data is served from now (`getResidencyView()`); `unknown` when left out (fail safe). */
  readonly residency?: ResidencyView;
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
  // The signed label already carries its own brackets ("European Union (Helsinki, Finland)"), so the
  // cloud region follows a middle dot, never a second pair of brackets.
  const where = `${w.label} · ${active.cloudRegion}`;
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
  const view = viewOf(opts);
  const active = view.kind === "interim" ? view.active : null;
  const out: ResolvedPlace[] = [];
  let placed = false;
  for (const p of map.places) {
    const region = dataRegion(p.key);
    const whereData = Boolean(region) || Object.hasOwn(HOSTING_PLACES, p.key);
    // ACA-3137 h3: unknown answer: no registry region or hosting place is shown as where data is.
    if (view.kind === "unknown" && whereData) continue;
    if (active && whereData) {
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

/** The view to resolve with: `unknown` when none is given (never a Gulf region as active by default). */
function viewOf(opts: ResolveOptions): ResidencyView {
  return opts.residency ?? { kind: "unknown" };
}

/**
 * The owner's region display while the API names a running interim entry (ACA-3137 waves h2, h3): the
 * running region Active (temporary), then the UAE, Bahrain and Saudi Arabia, Paused due to current
 * circumstances, with the list's title; null for any other answer.
 */
export function resolveRegionDisplay(
  opts: ResolveOptions = {},
): { readonly title: string; readonly rows: readonly RegionDisplayItem[] } | null {
  const view = viewOf(opts);
  const rows = residencyDisplay(view.kind === "interim" ? view.active : null);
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

/**
 * The always-true words while the API's answer is unknown (ACA-3137 wave h3): "Academy data is hosted in
 * one location at a time." and a link to the current status; null when the API answered (interim or
 * registry). From the `residency` namespace, English where the language has none yet.
 */
export function resolveResidencyFallback(
  opts: ResolveOptions = {},
): { readonly title: string; readonly line: string; readonly status: string } | null {
  if (viewOf(opts).kind !== "unknown") return null;
  const say = (k: ResidencyWordKey) => residencyWord(k, opts.words, opts.english);
  return { title: say("list.title"), line: say("fallback.line"), status: say("fallback.status") };
}
