import type { AlertLevel, ClockTime, IsoDateTime, TextRef } from "./common";
import type { StandardKey } from "./academies";
import type { AlertSignal } from "./overview";

/*
 * ALERT RULES (board CcAlerts, the "Alert rules" button): what raises each kind of alert, read
 * only. A rule is a signal the nightly run or a live counter watches; the sheet says what it
 * watches, how often, at which level it raises, which standard of the pack it follows and how
 * many alerts of it are open in the caller's view. The authority's pack and the platform decide
 * the rules, so no call here changes one. Counts only: no academy, person or child.
 */

export interface AlertRuleRow {
  signal: AlertSignal;
  /** The levels the signal raises at, most serious first. */
  levels: readonly AlertLevel[];
  /** The rule as a sentence the app words (`alertRule`, `oversight.alertRule.<key>`). */
  rule: TextRef;
  /** `nightly`: worked out with the figures at the run's time; `live`: raised as it happens. */
  cadence: "nightly" | "live";
  /** The standard the signal watches, when it watches one, and the pack version it is in. */
  standardKey?: StandardKey;
  packVersion?: string;
  /** Alerts of this signal open in the caller's view. */
  open: number;
  /** Only the safeguarding lead sees which academy: everyone else sees that the alert exists. */
  restrictedTo?: "safeguarding_lead";
}

export interface AlertRulesView {
  rules: readonly AlertRuleRow[];
  /** The local time of the nightly run. */
  nightlyAt: ClockTime;
  workedOutAt: IsoDateTime;
}

export interface AlertRulesApi {
  /** The rules behind the alerts. Needs the alerts section. */
  getAlertRules(): Promise<AlertRulesView>;
}
