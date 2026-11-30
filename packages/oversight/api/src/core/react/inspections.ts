import type { InspectionsQuery } from "../../contracts/inspections";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The calendar's visits of a period. */
export const useInspections = (query: InspectionsQuery) =>
  useOversightRead("inspections", "listInspections", query, { keepPrevious: true });

/** What the plan drawer needs for one academy. Off while the drawer is closed. */
export const useInspectionPlanOptions = (academyId: string | null) =>
  useOversightRead(
    "inspections",
    "getInspectionPlanOptions",
    { academyId: academyId ?? "" },
    {
      enabled: academyId !== null,
    },
  );

/** "Due by risk": academies in reach, the riskiest first. */
export const useRiskList = (query: { scope?: string } = {}) =>
  useOversightRead("inspections", "getRiskList", query, { keepPrevious: true });

/**
 * Plans a visit. It shows up on the calendar, the academy's page and drawer, the map and the
 * overview's counts, so all of them are asked again.
 */
export const usePlanInspection = () =>
  useOversightWrite("planInspection", ["inspections", "academies", "entities", "overview", "map"]);
