import { TRIAGE_HOURS_KEYS, type TriageHours } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { TRIAGE_SETTINGS_PREFIX, triageHoursVia } from "../functions/triage-hours-rule";

/*
 * The triage hours that apply to an academy (HARDCODED-SCAN-PLAN move 9): the platform standard
 * (`safeguarding.triage.hours.*`, platform scope, default = `TRIAGE_SLA_HOURS`) and the academy's own
 * value, which counts only when it is not longer than the platform's (`triageHoursFrom`). If the
 * settings service cannot answer, the code's standard applies, so a deadline is never silently
 * lengthened beyond it. The reading itself is in `triage-hours-rule.ts`.
 */
export const triageHoursOf = (tenantId: string): Promise<TriageHours> =>
  triageHoursVia(
    {
      platform: () => settings.platformValues({ keys: [...TRIAGE_HOURS_KEYS] }),
      // The prefix the rule asks for, named here so the settings prefix scan can trace it.
      academy: () => settings.tenantValuesInternal({ tenantId, prefix: TRIAGE_SETTINGS_PREFIX }),
    },
    (e) =>
      warn("safety: triage hours unavailable; the platform standard applies", {
        error: e instanceof Error ? e.message : String(e),
      }),
  );
