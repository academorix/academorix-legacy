import type {
  AcademyRef,
  ClockTime,
  InspectionKind,
  InspectionStatus,
  LocalizedText,
  MapAcademiesView,
  RouteStop,
} from "@academorix/oversight-api";

import type { LngLat } from "./map-view.function";

/*
 * The day's visits as one list (the Today board). An inspector sees their own route, in the order
 * of their day; an official sees today's visits in their reach. Both come to the same row, so the
 * list, the record pane and the map read one shape.
 *
 * Pure: runs in node (lib/visits.test.ts).
 */

export interface VisitItem {
  id: string;
  academy: AcademyRef;
  time: ClockTime;
  kind: InspectionKind;
  status: InspectionStatus;
  at: LngLat;
  /** 1 for the first stop of an inspector's day. */
  order: number | null;
  /** The visit's number as the authority writes it. */
  number: string | null;
  branch: LocalizedText | null;
  findingsTotal: number | null;
  /** The academy gave an address and no pin: the stop is drawn at its area's centre. */
  placeApproximate: boolean;
  /** False for an unannounced visit. */
  noticeToAcademy: boolean | null;
}

export function visitsOfRoute(stops: readonly RouteStop[]): VisitItem[] {
  return [...stops]
    .sort((a, b) => a.order - b.order)
    .map((s) => ({
      id: s.inspection.id,
      academy: s.inspection.academy,
      time: s.inspection.time,
      kind: s.inspection.kind,
      status: s.inspection.status,
      at: s.inspection.branch.at,
      order: s.order,
      number: s.inspection.number,
      branch: s.inspection.branch.name,
      findingsTotal: s.inspection.findingsTotal,
      placeApproximate: s.placeApproximate,
      noticeToAcademy: s.inspection.noticeToAcademy,
    }));
}

export function visitsOfMap(view: MapAcademiesView | null | undefined): VisitItem[] {
  if (!view) return [];
  return [...view.inspections]
    .sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id))
    .map((i) => ({
      id: i.id,
      academy: i.academy,
      time: i.time,
      kind: i.kind,
      status: i.status,
      at: i.at,
      order: null,
      number: null,
      branch: null,
      findingsTotal: null,
      placeApproximate: false,
      noticeToAcademy: null,
    }));
}

/** How many of the day's visits are done, and which one is next or under way. */
export function daySummary(visits: readonly VisitItem[]) {
  const live = visits.filter((v) => v.status !== "cancelled");
  return {
    total: live.length,
    done: live.filter((v) => v.status === "done").length,
    current:
      live.find((v) => v.status === "on_site") ?? live.find((v) => v.status === "next") ?? null,
  };
}
