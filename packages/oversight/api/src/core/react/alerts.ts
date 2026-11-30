import type { AlertsQuery } from "../../contracts/alerts";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The alerts list: serious first, then newest. The paging is the caller's (`limit`). */
export const useAlerts = (query: AlertsQuery = {}) =>
  useOversightRead("alerts", "listAlerts", query, { keepPrevious: true });

const AFTER = ["alerts", "overview", "entities", "session", "audit"] as const;

/** Marks an alert as seen. */
export const useAcknowledgeAlert = () => useOversightWrite("acknowledgeAlert", AFTER);
/** Hands an alert to an official, or takes it back. */
export const useAssignAlert = () => useOversightWrite("assignAlert", AFTER);
/** Takes an alert off the open list with a written reason. */
export const useDismissAlert = () => useOversightWrite("dismissAlert", AFTER);
