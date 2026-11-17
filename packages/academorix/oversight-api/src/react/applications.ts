import type { ListApplicationsQuery } from "../contracts/applications";
import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * Registration applications. Approving makes the academy a register entry, counted everywhere, so
 * a decision asks the register, the overview, the map, the national view and the counts again.
 */
const DECIDED = ["academies", "overview", "map", "session", "audit"] as const;

export const useStartRegistration = () => useOversightWrite("startRegistration", DECIDED);
export const useApplications = (query: ListApplicationsQuery = {}) =>
  useOversightRead("academies", "listApplications", query, { keepPrevious: true });
export const useApplication = (applicationId: string | null) =>
  useOversightRead(
    "academies",
    "getApplication",
    { applicationId: applicationId ?? "" },
    { enabled: applicationId !== null },
  );
export const useDecideApplication = () => useOversightWrite("decideApplication", DECIDED);
export const useRequestMoreInformation = () =>
  useOversightWrite("requestMoreInformation", ["academies", "audit"]);
