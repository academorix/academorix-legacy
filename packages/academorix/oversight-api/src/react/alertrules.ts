import { useOversightRead } from "./hooks";

/** The rules behind the alerts (read only), asked when the sheet opens. */
export const useAlertRules = (enabled = true) =>
  useOversightRead("alerts", "getAlertRules", undefined, { enabled });
