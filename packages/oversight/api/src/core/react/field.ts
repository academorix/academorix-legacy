import type { CorrectiveActionsQuery, RouteQuery } from "../../contracts/field";
import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * Inspections in the field. A visit's writes change the calendar, the academy's page and drawer,
 * the map and the overview once its report is sent, so all of them are asked again.
 */
const VISIT_REFRESHES = ["inspections", "academies", "entities", "overview", "map"] as const;

/** A day's visits as each inspector's route. */
export const useInspectionRoute = (query: RouteQuery) =>
  useOversightRead("inspections", "getInspectionRoute", query, { keepPrevious: true });

export const useSendRouteToPhone = () => useOversightWrite("sendRouteToPhone", ["inspections"]);

/** The inspector app's home: the caller's own day. Off for an official who makes no visits. */
export const useInspectorHome = (enabled = true) =>
  useOversightRead("inspections", "getInspectorHome", undefined, { enabled });

/**
 * The key the caller's device seals its outbox with (IN-7). Never kept after the screen that asked
 * goes (`gcTime: 0`); hand it to `openDeviceOutbox` from `@academorix/oversight-api/device-vault`.
 */
export const useInspectorDeviceKey = (enabled = true) =>
  useOversightRead("inspections", "getInspectorDeviceKey", undefined, { enabled, gcTime: 0 });

/**
 * Reports an audit event the device queued (ACA-862): hand its `mutateAsync` to
 * `reportPendingEvents` from `@academorix/oversight-api/device-vault`, with the event's
 * `clientEventId` as the intent key.
 */
export const useReportDeviceEvent = () => useOversightWrite("reportDeviceEvent", ["audit"]);

/** A visit's checklist. */
export const useVisitChecklist = (inspectionId: string | null) =>
  useOversightRead(
    "inspections",
    "getVisitChecklist",
    { inspectionId: inspectionId ?? "" },
    { enabled: inspectionId !== null },
  );

export const useStartVisit = () => useOversightWrite("startVisit", VISIT_REFRESHES);
export const useAnswerChecklistItem = () =>
  useOversightWrite("answerChecklistItem", ["inspections"]);
export const useRecordFinding = () => useOversightWrite("recordFinding", ["inspections"]);
export const useCloseVisit = () => useOversightWrite("closeVisit", VISIT_REFRESHES);

/** Corrective actions across the academies in reach. */
export const useCorrectiveActions = (query: CorrectiveActionsQuery = {}) =>
  useOversightRead("inspections", "listCorrectiveActions", query, { keepPrevious: true });

export const useCorrectiveAction = (actionId: string | null) =>
  useOversightRead(
    "inspections",
    "getCorrectiveAction",
    { actionId: actionId ?? "" },
    { enabled: actionId !== null },
  );

export const useDecideCorrectiveAction = () =>
  useOversightWrite("decideCorrectiveAction", ["inspections", "academies", "entities", "overview"]);
export const useAddCorrectiveActionToCase = () =>
  useOversightWrite("addCorrectiveActionToCase", ["inspections", "cases"]);
