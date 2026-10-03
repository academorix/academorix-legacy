import type { SeasonStatus } from "@academorix/domain";
import { APIError } from "encore.dev/api";

/** Season statuses as stored (`structure_seasons.status` is text). */
const SEASON_STATUSES: readonly SeasonStatus[] = ["upcoming", "active", "closed", "archived"];

/** A stored or requested status as the domain's `SeasonStatus`; anything else is invalid. */
export function seasonStatus(s: string): SeasonStatus {
  const hit = SEASON_STATUSES.find((x) => x === s);
  if (!hit) throw APIError.invalidArgument(`unknown season status "${s}"`);
  return hit;
}
