import type {
  AlertLevel,
  BandedCount,
  ClockTime,
  Idempotent,
  IsoDateTime,
  OfficialRef,
  Revisioned,
  TextRef,
} from "./common";
import type { StandardKey } from "./academies";
import type { AlertSignal } from "./overview";
import type { OfficialRole } from "./session";

/*
 * ALERT RULES (board CcAlerts, the "Alert rules" button): what raises each kind of alert. A rule
 * is a signal the nightly run or a live counter watches; the sheet says what it watches, how
 * often, at which level it raises, which standard of the pack it follows and how many alerts of
 * it are open in the caller's view. Counts only: no academy, person or child.
 *
 * The board draws the button and no editor, so the rules are edited, never created or deleted:
 * the twelve signals are the platform's. An official who may change settings can move a rule's
 * threshold (the signals that have one), switch it off (not the statutory ones) and say which
 * roles receive its alerts. `saveAlertRule` changes what the next nightly run raises; it closes
 * and re-levels no alert that is already open. `previewAlertRule` says what a threshold would
 * have raised in the last 30 days before it is saved.
 */

/** What a threshold is measured in. The words are the app's (`oversight.alerts.rules.unit.<unit>`). */
export type AlertThresholdUnit = "pct" | "days";

/** The one number a rule can be tuned by, with the range the server accepts. */
export interface AlertThreshold {
  unit: AlertThresholdUnit;
  value: number;
  min: number;
  max: number;
  /** Whole steps from `min`: a value off the step is `invalid_argument`. */
  step: number;
  /** What the pack and the platform ship. */
  default: number;
}

export interface AlertRuleRow {
  signal: AlertSignal;
  /** The rule's id for `saveAlertRule` and `previewAlertRule`: the signal's own key. */
  ruleId: string;
  /** Changes on every saved change to this rule. Send it back with `saveAlertRule`. */
  revision: string;
  /** False: the nightly run and the live counters raise no new alert of this signal. */
  enabled: boolean;
  /** Absent for a signal that is an event, not a measure (a complaint, a weather alert, a lapse). */
  threshold?: AlertThreshold;
  /** The roles whose officials receive the alerts of this rule, in the matrix's order. */
  audience: readonly OfficialRole[];
  /**
   * `statutory`: the rule cannot be switched off. `audience`: its audience is fixed by law (the
   * safeguarding lead only). Both are the server's answer, never a client rule.
   */
  locked?: { statutory: boolean; audience: boolean };
  /** The last change to the rule: who and when. Absent for a rule nobody changed. */
  changedBy?: { official: OfficialRef; at: IsoDateTime };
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
  /**
   * The roles an alert can be sent to: roles that have the alerts section and have an official in
   * the caller's reach. `saveAlertRule` refuses an audience outside this list.
   */
  audienceOptions: readonly OfficialRole[];
  can: { edit: boolean };
}

export interface SaveAlertRuleInput extends Idempotent, Revisioned {
  ruleId: string;
  /** Required for a rule that has a threshold, refused for one that has none. */
  threshold?: number;
  enabled: boolean;
  /** At least one role while the rule is on. */
  audience: readonly OfficialRole[];
}

export interface PreviewAlertRuleInput {
  ruleId: string;
  threshold: number;
}

/**
 * What a threshold would have raised in the last 30 days. Counts of alerts, banded the way a
 * safety count is (`none`, `under` the authority's floor, `atLeast` it): suppression applies to
 * the preview as to every count, and `change` is the direction only.
 */
export interface AlertRulePreview {
  ruleId: string;
  threshold: number;
  /** The window, in days. */
  days: number;
  /** With the threshold in force now. */
  current: BandedCount;
  /** With `threshold`. */
  proposed: BandedCount;
  change: "more" | "fewer" | "same";
  /** A saved change counts from the next nightly run: no open alert is closed or raised by it. */
  effectiveFrom: "next_run";
}

export interface AlertRulesApi {
  /** The rules behind the alerts. Needs the alerts section. */
  getAlertRules(): Promise<AlertRulesView>;
  /**
   * Changes one rule. Needs `can.edit`. `not_found` for a rule that does not exist or the caller
   * may not see; `permission_denied` without it; `invalid_argument` with field details for
   * `threshold` (outside the range, off the step, given for a rule that has none, missing for one
   * that has), `audience` (empty while on, or a role outside `audienceOptions`) and `enabled`;
   * `failed_precondition` with reason `statutory_rule` (switching off a statutory rule) or
   * `audience_fixed` (changing the audience of a rule the law fixes); `aborted` with reason
   * `stale_revision` when `revision` is not the rule's current one. Audited (a settings line with
   * the fields before and after). Answers the rule as it now stands.
   */
  saveAlertRule(input: SaveAlertRuleInput): Promise<AlertRuleRow>;
  /**
   * What a threshold would have raised in the last 30 days (a read: nothing is saved). Needs
   * `can.edit`. `failed_precondition` with reason `no_threshold` for a rule that has none;
   * `invalid_argument` for a threshold outside the range.
   */
  previewAlertRule(query: PreviewAlertRuleInput): Promise<AlertRulePreview>;
}
