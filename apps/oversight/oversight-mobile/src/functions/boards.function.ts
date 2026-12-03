import {
  useAlerts,
  useInspectorHome,
  useMapAcademies,
  useSession,
} from "@academorix/oversight-api/react";
import { useMemo } from "react";

import { academiesOf } from "./academies.function";
import { pinsOf, type BranchPin } from "./map-view.function";
import { visitsOfMap, visitsOfRoute } from "./visits.function";

/*
 * What the boards read. A list and the pushed record screen on a phone read the same hook, so the
 * record a row opens is always the row's own.
 */

/**
 * The day's visits: the route of an official who carries out visits; for the others, the visits of
 * today in reach. The session's capability decides, never the role's name.
 */
export function useDayVisits() {
  const session = useSession();
  const isInspector = session.data?.can.conductInspections === true;
  const home = useInspectorHome(isInspector);
  const map = useMapAcademies({});
  const query = isInspector ? home : map;
  const visits = useMemo(
    () => (isInspector ? visitsOfRoute(home.data?.visits ?? []) : visitsOfMap(map.data)),
    [isInspector, home.data, map.data],
  );
  return { visits, query, isInspector };
}

/** The academies in reach that the official may open by name, with their branches. */
export function useAcademyItems() {
  const map = useMapAcademies({});
  const items = useMemo(
    () => academiesOf(pinsOf(map.data, "academies") as BranchPin[]),
    [map.data],
  );
  return { items, query: map, view: map.data ?? null };
}

const OPEN_ALERTS = { tab: "open" } as const;

/** The open alerts in reach (M3, ACA-1331): the list and a pushed alert read the same query. */
export const useOpenAlerts = () => useAlerts(OPEN_ALERTS);
