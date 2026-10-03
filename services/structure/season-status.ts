import type { SeasonStatus, SportKey, TeamLevel } from "@academorix/domain";
import { APIError } from "encore.dev/api";

/** Season statuses as stored (`structure_seasons.status` is text). */
const SEASON_STATUSES: readonly SeasonStatus[] = ["upcoming", "active", "closed", "archived"];

/** A stored or requested status as the domain's `SeasonStatus`; anything else is invalid. */
export function seasonStatus(s: string): SeasonStatus {
  const hit = SEASON_STATUSES.find((x) => x === s);
  if (!hit) throw APIError.invalidArgument(`unknown season status "${s}"`);
  return hit;
}

const TEAM_LEVELS: readonly TeamLevel[] = ["foundation", "development", "advanced", "elite"];
const SPORT_KEYS: readonly SportKey[] = [
  "football",
  "swimming",
  "tennis",
  "basketball",
  "karate",
  "generic",
];

/** A stored team level as the domain's `TeamLevel`. */
export function teamLevel(s: string): TeamLevel {
  const hit = TEAM_LEVELS.find((x) => x === s);
  if (!hit) throw APIError.internal(`stored team level "${s}" is not a known level`);
  return hit;
}

/** A stored sport key as the domain's `SportKey`. */
export function sportKey(s: string): SportKey {
  const hit = SPORT_KEYS.find((x) => x === s);
  if (!hit) throw APIError.internal(`stored sport key "${s}" is not a known sport`);
  return hit;
}
