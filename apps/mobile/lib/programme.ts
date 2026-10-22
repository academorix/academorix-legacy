import type { PictogramName } from "@academorix/brand/pictograms";

type PictoName = Exclude<PictogramName, "symbol">;
import type { SportKey } from "@academorix/domain";

import type { AcademorixMessageKey } from "./message";

/**
 * Programme slots (Brand System · Programme colours). Programmes are a subordinate layer:
 * they help people find and sort things — a tag, a 4px calendar tab, a chart series — and
 * never colour a button, a status or the logo.
 */
export type Programme =
  | "team"
  | "aquatic"
  | "individual"
  | "academic"
  | "combat"
  | "youth"
  | "elite"
  | "community";

/**
 * Which programme a sport sorts under — the one place this mapping lives.
 * (Requested upstream as `SportConfig.programme`; see REMAINING-TASKS.md.)
 */
const SPORT_PROGRAMME: Record<SportKey, Programme> = {
  football: "team",
  basketball: "team",
  swimming: "aquatic",
  tennis: "individual",
  karate: "combat",
  volleyball: "team",
  handball: "team",
  padel: "individual",
  athletics: "individual",
  gymnastics: "individual",
  generic: "community",
};

/** The sport's own pictogram (selection, filters, event cards) — never on a programme tag. */
const SPORT_PICTOGRAM: Record<SportKey, PictoName> = {
  football: "sport-football",
  basketball: "sport-basketball",
  swimming: "sport-swimming",
  tennis: "sport-tennis",
  karate: "sport-martial-arts",
  // shortcut: no volleyball / handball / padel pictograms in @academorix/brand yet; add them there first.
  volleyball: "sport-other",
  handball: "sport-other",
  padel: "sport-other",
  athletics: "sport-athletics",
  gymnastics: "sport-gymnastics",
  generic: "sport-other",
};

export function programmeOf(sportKey: string): Programme {
  return SPORT_PROGRAMME[sportKey as SportKey] ?? "community";
}

export function sportPictogram(sportKey: string): PictoName {
  return SPORT_PICTOGRAM[sportKey as SportKey] ?? "sport-other";
}

export interface ProgrammeMeta {
  labelKey: AcademorixMessageKey;
  icon: PictoName;
  /** Solid fill (dark surfaces, calendar tabs, chart series). */
  solid: string;
  /** Soft fill (light surfaces); the label takes `--color-programme-*-soft-foreground`. */
  soft: string;
}

/** Static class names so Uniwind can see every one of them. */
export const PROGRAMMES: Record<Programme, ProgrammeMeta> = {
  team: {
    labelKey: "mobile.labels.programme.team",
    icon: "programme-team",
    solid: "bg-programme-team",
    soft: "bg-programme-team-soft",
  },
  aquatic: {
    labelKey: "mobile.labels.programme.aquatic",
    icon: "programme-aquatic",
    solid: "bg-programme-aquatic",
    soft: "bg-programme-aquatic-soft",
  },
  individual: {
    labelKey: "mobile.labels.programme.individual",
    icon: "programme-individual",
    solid: "bg-programme-individual",
    soft: "bg-programme-individual-soft",
  },
  academic: {
    labelKey: "mobile.labels.programme.academic",
    icon: "programme-academic",
    solid: "bg-programme-academic",
    soft: "bg-programme-academic-soft",
  },
  combat: {
    labelKey: "mobile.labels.programme.combat",
    icon: "programme-combat",
    solid: "bg-programme-combat",
    soft: "bg-programme-combat-soft",
  },
  youth: {
    labelKey: "mobile.labels.programme.youth",
    icon: "programme-youth",
    solid: "bg-programme-youth",
    soft: "bg-programme-youth-soft",
  },
  elite: {
    labelKey: "mobile.labels.programme.elite",
    icon: "programme-elite",
    solid: "bg-programme-elite",
    soft: "bg-programme-elite-soft",
  },
  community: {
    labelKey: "mobile.labels.programme.community",
    icon: "programme-community",
    solid: "bg-programme-community",
    soft: "bg-programme-community-soft",
  },
};

/** CSS variable for a programme's solid colour (SVG chart series, calendar tabs). */
export const programmeVar = (p: Programme) => `--color-programme-${p}` as const;
