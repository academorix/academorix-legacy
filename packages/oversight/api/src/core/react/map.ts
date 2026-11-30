import type { CoverageMinutes, HeatmapQuery, MapAcademiesQuery } from "../../contracts/map";
import type { SportKey } from "../../contracts/common";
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

/**
 * One figures layer of the heat map, for one month. `enabled: false` keeps it off while the
 * layer is not shown (the map workspace shows one figures layer at a time).
 */
export const useHeatmap = (query: HeatmapQuery, options: { enabled?: boolean } = {}) =>
  useOversightRead("map", "getHeatmap", query, { enabled: options.enabled, keepPrevious: true });

/** Coverage of one sport within a drive time. `enabled: false` keeps it off while not shown. */
export const useCoverage = (
  query: { sport: SportKey; minutes: CoverageMinutes; scope?: string },
  options: { enabled?: boolean } = {},
) =>
  useOversightRead("map", "getCoverage", query, { enabled: options.enabled, keepPrevious: true });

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
