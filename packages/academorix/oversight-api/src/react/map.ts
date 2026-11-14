import type { CoverageMinutes, HeatmapQuery, MapAcademiesQuery } from "../contracts/map";
import type { SportKey } from "../contracts/common";
import { useOversightRead, useOversightWrite } from "./hooks";

/** Academies on the map: clusters per area, branch pins, today's inspections. */
export const useMapAcademies = (query: MapAcademiesQuery = {}) =>
  useOversightRead("map", "getMapAcademies", query, { keepPrevious: true });

/** The academies of one area (the side panel). Off until an area is chosen. */
export const useMapAreaAcademies = (query: ({ areaId: string } & MapAcademiesQuery) | null) =>
  useOversightRead("map", "listMapAreaAcademies", query ?? { areaId: "" }, {
    enabled: query !== null,
    keepPrevious: true,
  });

/** One figures layer of the heat map, for one month. */
export const useHeatmap = (query: HeatmapQuery) =>
  useOversightRead("map", "getHeatmap", query, { keepPrevious: true });

export const useCoverage = (query: { sport: SportKey; minutes: CoverageMinutes; scope?: string }) =>
  useOversightRead("map", "getCoverage", query, { keepPrevious: true });

/** What a chosen set of gaps holds together. Off while nothing is chosen. */
export const useCoverageArea = (query: {
  sport: SportKey;
  minutes: CoverageMinutes;
  gapIds: readonly string[];
}) =>
  useOversightRead("map", "getCoverageArea", query, {
    enabled: query.gapIds.length > 0,
    keepPrevious: true,
  });

/** Saves the places chosen for new licences; the coverage view is asked again afterwards. */
export const useSaveLicencePlan = () => useOversightWrite("saveLicencePlan", ["map"]);
