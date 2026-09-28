import { SPORTS, sport, type SportConfig } from "@academorix/domain";

/**
 * Programme = the brand's sport-family colour slot. The registry does not carry one yet
 * (requested from main), so it is derived from the sport's *shape* — squad size and
 * capabilities — never from its name. A new sport lands in the right family for free.
 */
export type Programme = "team" | "aquatic" | "individual" | "combat" | "community";

export function programmeOf(s: SportConfig): Programme {
  if (s.teamSize !== null && s.teamSize > 1) return "team";
  if (s.capabilities.includes("BELT_PROGRESSION")) return "combat";
  if (s.capabilities.includes("TIME_TRIALS")) return "aquatic";
  if (s.capabilities.length === 0) return "community";
  return "individual";
}

export const PROGRAMME_LABEL: Record<Programme, string> = {
  team: "Team sports",
  aquatic: "Aquatic",
  individual: "Individual sports",
  combat: "Combat sports",
  community: "Community",
};

/**
 * Tag classes: soft fill on paper, solid fill on night (brand rule "soft on light, solid on
 * dark"). Written out in full so Tailwind can see every class.
 */
export const PROGRAMME_TAG: Record<Programme, string> = {
  team: "bg-(--programme-team-soft) text-(--programme-team-soft-foreground) dark:bg-programme-team dark:text-(--programme-team-foreground)",
  aquatic:
    "bg-(--programme-aquatic-soft) text-(--programme-aquatic-soft-foreground) dark:bg-programme-aquatic dark:text-(--programme-aquatic-foreground)",
  individual:
    "bg-(--programme-individual-soft) text-(--programme-individual-soft-foreground) dark:bg-programme-individual dark:text-(--programme-individual-foreground)",
  combat:
    "bg-(--programme-combat-soft) text-(--programme-combat-soft-foreground) dark:bg-programme-combat dark:text-(--programme-combat-foreground)",
  community:
    "bg-(--programme-community-soft) text-(--programme-community-soft-foreground) dark:bg-programme-community dark:text-(--programme-community-foreground)",
};

/** Solid programme colour — 4px calendar tabs and bars, solid in both themes. */
export const PROGRAMME_SOLID: Record<Programme, string> = {
  team: "bg-programme-team",
  aquatic: "bg-programme-aquatic",
  individual: "bg-programme-individual",
  combat: "bg-programme-combat",
  community: "bg-programme-community",
};

/** The fallback profile the registry uses for any sport not yet coded. */
export const FALLBACK_SPORT = sport(null);

/** Every coded sport, registry order, with the fallback profile last. */
export const REGISTRY_SPORTS: readonly SportConfig[] = [
  ...Object.values(SPORTS).filter((s) => s.key !== FALLBACK_SPORT.key),
  FALLBACK_SPORT,
];
