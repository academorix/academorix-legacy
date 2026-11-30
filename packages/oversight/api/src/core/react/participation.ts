import type { ParticipationQuery } from "../../contracts/participation";
import type { SportKey } from "../../contracts/common";
import { useOversightRead } from "./hooks";

/** Participation by sport, age band, gender and place, suppressed by the server. */
export const useParticipation = (query: ParticipationQuery = {}) =>
  useOversightRead("participation", "getParticipation", query, { keepPrevious: true });

/** The pathway of one sport for its federation: counts at each stage, coaches, nominations. */
export const usePathway = (sport?: SportKey) =>
  useOversightRead("participation", "getPathway", { sport });
