import type {
  AlertRulePreview,
  AlertRuleRow,
  AlertRulesApi,
  AlertRulesView,
  AlertThreshold,
  AlertThresholdUnit,
} from "../contracts/alertrules";
import type { AlertLevel } from "../contracts/common";
import type { AlertSignal } from "../contracts/overview";
import type { OfficialRole } from "../contracts/session";
import { ApiError } from "../core/errors";
import { PACK } from "./academies-data";
import { adminOf, recordAudit, type StoredAlertRule } from "./admin-state";
import { ALERT_SEEDS, isDismissed, raisedSeed, seedLeaf } from "./alerts-data";
import { LOCAL_NOW } from "./base";
import { privacyFor } from "./privacy";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import { triageTimesShared } from "./shows";

/*
 * The rules behind the alerts (ALERTS domain, board CcAlerts "Alert rules"), on sample data. A
 * rule's signal, levels and cadence are the platform's; the demo lets an official who may change
 * settings move a threshold, switch a rule off and choose its audience (`saveAlertRule`), and
 * preview what a threshold would have raised (`previewAlertRule`). The open count is the caller's
 * own view (in reach, on the authority's links), the same count the list's tabs make; a change
 * counts from the next nightly run, so it never moves an open alert.
 */

/** In the order the sheet lists them: the most serious signals first. */
const SIGNALS: readonly AlertSignal[] = [
  "safeguarding_alert",
  "immediate_danger",
  "unlicensed_operator",
  "appeal_decision_due",
  "corrective_overdue",
  "sessions_below_ratio",
  "report_late",
  "evidence_overdue",
  "credential_expired",
  "licence_expiring",
  "licence_lapsed",
  "complaint_logged",
  "weather_alert",
];

/** Signals that are raised as they happen; the rest are worked out with the night's figures. */
const LIVE: ReadonlySet<AlertSignal> = new Set([
  "safeguarding_alert",
  "immediate_danger",
  "unlicensed_operator",
  "complaint_logged",
  "weather_alert",
]);

const RANK: Record<AlertLevel, number> = { serious: 0, warning: 1, info: 2 };

/** How a magnitude of the history meets the threshold: above it, at least it, or within it. */
type Raised = "above" | "at_least" | "within";

interface Tuning {
  unit: AlertThresholdUnit;
  min: number;
  max: number;
  step: number;
  default: number;
  raised: Raised;
  /**
   * The last 30 days' events as the rule measures them (the sample world's own: a share of
   * sessions, a number of days). A threshold raises the ones it meets: alerts, never children.
   */
  history: readonly number[];
}

/** The signals that are a measure, and what each can be tuned by. The other signals are events. */
const TUNING: Partial<Record<AlertSignal, Tuning>> = {
  sessions_below_ratio: {
    unit: "pct",
    min: 1,
    max: 20,
    step: 1,
    default: 5,
    raised: "above",
    history: [2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 8, 9, 10, 11, 12, 14, 16, 19],
  },
  licence_expiring: {
    unit: "days",
    min: 7,
    max: 90,
    step: 1,
    default: 30,
    raised: "within",
    history: [4, 9, 12, 15, 21, 28, 33, 41, 47, 58, 66, 80],
  },
  report_late: {
    unit: "days",
    min: 1,
    max: 30,
    step: 1,
    default: 1,
    raised: "at_least",
    history: [1, 1, 2, 3, 3, 5, 6, 9, 12, 14, 21],
  },
  evidence_overdue: {
    unit: "days",
    min: 1,
    max: 30,
    step: 1,
    default: 5,
    raised: "at_least",
    history: [2, 3, 4, 5, 5, 6, 7, 8, 9, 11, 14],
  },
  corrective_overdue: {
    unit: "days",
    min: 0,
    max: 14,
    step: 1,
    default: 1,
    raised: "at_least",
    history: [0, 1, 1, 2, 3, 4, 6, 7, 9],
  },
  credential_expired: {
    unit: "days",
    min: 0,
    max: 30,
    step: 1,
    default: 0,
    raised: "above",
    history: [0, 0, 1, 2, 2, 3, 5, 8, 13],
  },
  appeal_decision_due: {
    unit: "days",
    min: 1,
    max: 14,
    step: 1,
    default: 3,
    raised: "within",
    history: [1, 2, 3, 3, 5, 7, 10],
  },
};

/** Signals the law keeps on: an official cannot switch them off. */
const STATUTORY: ReadonlySet<AlertSignal> = new Set(["safeguarding_alert", "unlicensed_operator"]);

/** The roles that can be sent an alert, in the matrix's order. */
const ALERT_ROLES: readonly OfficialRole[] = [
  "chairman",
  "head_of_licensing",
  "inspector",
  "safeguarding_lead",
  "call_centre",
];

/** Who receives each signal's alerts until an official chooses otherwise. */
const DEFAULT_AUDIENCE: Record<AlertSignal, readonly OfficialRole[]> = {
  safeguarding_alert: ["safeguarding_lead"],
  // The duty officer is a supervisor of licensing; the chairman hears of every immediate danger.
  immediate_danger: ["chairman", "head_of_licensing"],
  unlicensed_operator: ["chairman", "head_of_licensing", "call_centre"],
  complaint_logged: ["head_of_licensing", "call_centre"],
  weather_alert: ["chairman", "head_of_licensing", "inspector"],
  licence_lapsed: ["chairman", "head_of_licensing"],
  appeal_decision_due: ["chairman", "head_of_licensing"],
  corrective_overdue: ["head_of_licensing", "inspector"],
  sessions_below_ratio: ["head_of_licensing", "inspector"],
  report_late: ["head_of_licensing", "inspector"],
  evidence_overdue: ["head_of_licensing", "inspector"],
  credential_expired: ["head_of_licensing", "inspector"],
  licence_expiring: ["head_of_licensing", "inspector"],
};

const PREVIEW_DAYS = 30;

const invalid = (field: string, message: string) =>
  new ApiError("invalid_argument", "Some fields need another look.", [{ field, message }]);

/** How many events of the history a threshold raises. */
function raises(tuning: Tuning, threshold: number): number {
  return tuning.history.filter((m) =>
    tuning.raised === "above"
      ? m > threshold
      : tuning.raised === "at_least"
        ? m >= threshold
        : m <= threshold,
  ).length;
}

/** The roles an alert can go to for this caller: they have the section and someone in reach. */
function audienceOptions({ world, official }: Caller): OfficialRole[] {
  const roles = new Set(
    world.officials
      .filter(
        (o) =>
          o.can.sections.includes("alerts") && o.leaves.some((l) => official.leaves.includes(l)),
      )
      .map((o) => o.role),
  );
  return ALERT_ROLES.filter((r) => roles.has(r));
}

const recordOf = (signal: AlertSignal) => `alertrule:${signal}`;

export function alertRulesFixture(rt: FixtureRuntime): AlertRulesApi {
  /** The signals this caller may see (the safeguarding one only where triage times are shared). */
  const visible = (): AlertSignal[] =>
    SIGNALS.filter((s) => triageTimesShared(rt.state) || s !== "safeguarding_alert");

  const stored = (signal: AlertSignal): StoredAlertRule | undefined =>
    adminOf(rt).alertRules[signal];

  const thresholdOf = (signal: AlertSignal): AlertThreshold | undefined => {
    const t = TUNING[signal];
    if (!t) return undefined;
    return {
      unit: t.unit,
      value: stored(signal)?.threshold ?? t.default,
      min: t.min,
      max: t.max,
      step: t.step,
      default: t.default,
    };
  };

  const rowOf = (caller: Caller, signal: AlertSignal): AlertRuleRow => {
    const { world, official } = caller;
    const own = ALERT_SEEDS.filter((a) => a.signal === signal);
    const levels = [...new Set(own.map((a) => a.level))].sort((a, b) => RANK[a] - RANK[b]);
    // Raised while the demo ran (an incident on a visit) count as the list counts them.
    const seeds = [...ALERT_SEEDS, ...(rt.state.raisedAlerts ?? []).map(raisedSeed)].filter((a) =>
      official.leaves.includes(seedLeaf(a)),
    );
    const changed = stored(signal);
    const threshold = thresholdOf(signal);
    return {
      signal,
      ruleId: signal,
      revision: revisionOf(rt.state, recordOf(signal)),
      enabled: changed?.enabled ?? true,
      ...(threshold ? { threshold } : {}),
      audience: (changed?.audience as OfficialRole[] | undefined) ?? [...DEFAULT_AUDIENCE[signal]],
      ...(STATUTORY.has(signal) || signal === "safeguarding_alert"
        ? {
            locked: {
              statutory: STATUTORY.has(signal),
              audience: signal === "safeguarding_alert",
            },
          }
        : {}),
      ...(changed
        ? { changedBy: { official: world.officialRef(changed.by), at: world.at(changed.at) } }
        : {}),
      levels: levels.length
        ? levels
        : signal === "licence_lapsed" || signal === "immediate_danger"
          ? ["serious"]
          : ["warning"],
      rule: {
        key: signal,
        ...(signal === "sessions_below_ratio" ? { params: { pct: threshold?.value ?? 5 } } : {}),
      },
      cadence: LIVE.has(signal) ? "live" : "nightly",
      ...(signal === "sessions_below_ratio"
        ? {
            standardKey: "health_safety.sessions_within_ratio" as const,
            packVersion: PACK.version,
          }
        : {}),
      open: seeds.filter((a) => a.signal === signal && !isDismissed(rt.state, a)).length,
      ...(signal === "safeguarding_alert" ? { restrictedTo: "safeguarding_lead" as const } : {}),
    };
  };

  /** The caller, who must be able to edit, and the rule they may see. */
  const editor = (ruleId: string): { caller: Caller; signal: AlertSignal } => {
    const caller = rt.caller("alerts");
    const signal = visible().find((s) => s === ruleId);
    if (!signal) throw new ApiError("not_found", "Not found.");
    if (!caller.official.can.manageSettings)
      throw new ApiError("permission_denied", "Your role cannot change alert rules.");
    return { caller, signal };
  };

  /** A threshold the rule accepts, or the field the server names. */
  const checkThreshold = (signal: AlertSignal, value: unknown): number => {
    const t = TUNING[signal];
    if (!t) throw invalid("threshold", "This rule has no threshold.");
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < t.min ||
      value > t.max ||
      (value - t.min) % t.step !== 0
    )
      throw invalid("threshold", `A whole number from ${t.min} to ${t.max}.`);
    return value;
  };

  return {
    getAlertRules: () =>
      rt.read("getAlertRules", (): AlertRulesView => {
        const caller = rt.caller("alerts");
        const { world } = caller;
        return {
          rules: visible().map((signal) => rowOf(caller, signal)),
          nightlyAt: world.workedOutAt.slice(11, 16),
          workedOutAt: world.workedOutAt,
          audienceOptions: audienceOptions(caller),
          can: { edit: caller.official.can.manageSettings },
        };
      }),

    saveAlertRule: ({ ruleId, threshold, enabled, audience, revision, idempotencyKey }) =>
      rt.write("saveAlertRule", idempotencyKey, () => {
        const { caller, signal } = editor(ruleId);
        checkRevision(rt.state, recordOf(signal), revision);
        const tuning = TUNING[signal];
        const next: number | undefined = tuning
          ? checkThreshold(signal, threshold)
          : threshold === undefined
            ? undefined
            : checkThreshold(signal, threshold);
        if (typeof enabled !== "boolean") throw invalid("enabled", "On or off.");
        const roles = [...new Set(audience ?? [])];
        const options = audienceOptions(caller);
        if (enabled && roles.length === 0)
          throw invalid("audience", "Choose at least one role while the rule is on.");
        if (roles.some((r) => !options.includes(r)))
          throw invalid("audience", "Choose roles that can receive alerts in your reach.");
        if (!enabled && STATUTORY.has(signal))
          throw new ApiError(
            "failed_precondition",
            "The law keeps this rule on.",
            [],
            "statutory_rule",
          );
        const fixed = DEFAULT_AUDIENCE[signal];
        if (
          signal === "safeguarding_alert" &&
          (roles.length !== fixed.length || roles.some((r) => !fixed.includes(r)))
        )
          throw new ApiError(
            "failed_precondition",
            "The audience of this rule is fixed.",
            [],
            "audience_fixed",
          );
        const before = rowOf(caller, signal);
        const ordered = ALERT_ROLES.filter((r) => roles.includes(r));
        const changes: NonNullable<Parameters<typeof recordAudit>[3]["changes"]> = [];
        if (before.threshold && next !== undefined && before.threshold.value !== next)
          changes.push({
            field: { key: "alert_rule_threshold" },
            before: {
              key: "alert_rule_value",
              params: { value: before.threshold.value, unit: before.threshold.unit },
            },
            after: {
              key: "alert_rule_value",
              params: { value: next, unit: before.threshold.unit },
            },
          });
        if (before.enabled !== enabled)
          changes.push({
            field: { key: "alert_rule_state" },
            before: { key: before.enabled ? "alert_rule_on" : "alert_rule_off" },
            after: { key: enabled ? "alert_rule_on" : "alert_rule_off" },
          });
        if (before.audience.join() !== ordered.join())
          changes.push({
            field: { key: "alert_rule_audience" },
            before: { key: "alert_rule_roles", params: { count: before.audience.length } },
            after: { key: "alert_rule_roles", params: { count: ordered.length } },
          });
        // Nothing differs: the same rule as it stands, no new revision and no audit line.
        if (changes.length === 0) return before;
        adminOf(rt).alertRules[signal] = {
          ...(next !== undefined && next !== TUNING[signal]?.default ? { threshold: next } : {}),
          ...(enabled ? {} : { enabled }),
          ...(ordered.join() === DEFAULT_AUDIENCE[signal].join() ? {} : { audience: ordered }),
          by: caller.official.key,
          at: LOCAL_NOW,
        };
        bumpRevision(rt.state, recordOf(signal));
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "changed_alert_rule" },
          detail: { key: "alert_rule_from_next_run" },
          academy: "all",
          reference: signal,
          changes,
        });
        return rowOf(caller, signal);
      }),

    previewAlertRule: ({ ruleId, threshold }) =>
      rt.read("previewAlertRule", (): AlertRulePreview => {
        const { caller, signal } = editor(ruleId);
        const tuning = TUNING[signal];
        if (!tuning)
          throw new ApiError(
            "failed_precondition",
            "This rule has no threshold.",
            [],
            "no_threshold",
          );
        const proposed = checkThreshold(signal, threshold);
        const now = thresholdOf(signal)!.value;
        const p = privacyFor(caller.world.profile);
        const a = raises(tuning, now);
        const b = raises(tuning, proposed);
        return {
          ruleId: signal,
          threshold: proposed,
          days: PREVIEW_DAYS,
          current: p.banded(a, false),
          proposed: p.banded(b, false),
          change: b > a ? "more" : b < a ? "fewer" : "same",
          effectiveFrom: "next_run",
        };
      }),
  };
}
