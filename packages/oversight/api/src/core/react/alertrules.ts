import type { PreviewAlertRuleInput } from "../../contracts/alertrules";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The rules behind the alerts, with what each is set to now, asked when the sheet opens. */
export const useAlertRules = (enabled = true) =>
  useOversightRead("alerts", "getAlertRules", undefined, { enabled });

/**
 * Changes one rule (threshold, on or off, audience). The rule's own answer carries its new
 * `revision`; the alerts' reads and the audit log (a settings line) are asked again. Send the
 * rule's `revision` back with the save so an edit made from an older view is refused (`aborted`,
 * `stale_revision`).
 */
export const useSaveAlertRule = () => useOversightWrite("saveAlertRule", ["alerts", "audit"]);

/**
 * What a threshold would have raised in the last 30 days, banded. A read: asked again for each
 * value the official tries (`enabled` false until a value is chosen), never saved.
 */
export const usePreviewAlertRule = (query: PreviewAlertRuleInput | null) =>
  useOversightRead("alerts", "previewAlertRule", query ?? { ruleId: "", threshold: 0 }, {
    enabled: query !== null,
    keepPrevious: true,
  });
