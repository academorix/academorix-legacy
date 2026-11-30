/*
 * Colour Presets: colour-only token sets a Member may choose (requirement 8). The vendored set
 * (Apache-2.0, see assets/LICENSES/NOTICE) is data; an app passes it — or its own — to
 * `definePresets()`. Ids are neutral Product Names.
 */

import cobalt from "./generated/cobalt.json";
import coral from "./generated/coral.json";
import crimson from "./generated/crimson.json";
import emerald from "./generated/emerald.json";
import indigo from "./generated/indigo.json";
import ink from "./generated/ink.json";
import lavender from "./generated/lavender.json";
import mint from "./generated/mint.json";
import sky from "./generated/sky.json";
import tangerine from "./generated/tangerine.json";

export interface PresetDefinition {
  id: string;
  light: Readonly<Record<string, string>>;
  dark: Readonly<Record<string, string>>;
}

export interface PresetSet {
  ids: readonly string[];
  byId: ReadonlyMap<string, PresetDefinition>;
}

/** The ten vendored presets in their display order (8.6). */
export const VENDORED_PRESETS: readonly PresetDefinition[] = [
  sky,
  mint,
  lavender,
  coral,
  cobalt,
  indigo,
  crimson,
  tangerine,
  emerald,
  ink,
];

export function definePresets(presets: readonly PresetDefinition[]): PresetSet {
  const byId = new Map<string, PresetDefinition>();
  for (const p of presets) {
    if (p.id === "academy") throw new Error(`"academy" is reserved for the academy theme`);
    if (byId.has(p.id)) throw new Error(`duplicate preset ${p.id}`);
    byId.set(p.id, p);
  }
  return { ids: presets.map((p) => p.id), byId };
}

/** A preset's representative accent (swatch fallback when no image is shipped). */
export const presetAccent = (p: PresetDefinition, mode: "light" | "dark" = "light"): string =>
  p[mode]["accent"] ?? "oklch(0.5 0 0)";
