import { useOversightRead, useOversightWrite } from "./hooks";

/** The overview on an authority's first day. Asked only while the session's `setup` is set. */
export const useFirstRun = (enabled = true) =>
  useOversightRead("setup", "getFirstRun", undefined, { enabled });

/** Sends the invitation again to the academies that have not accepted. */
export const useRemindWaitingAcademies = () =>
  useOversightWrite("remindWaitingAcademies", ["setup"]);
