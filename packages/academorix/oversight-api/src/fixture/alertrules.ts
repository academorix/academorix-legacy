import type { AlertRuleRow, AlertRulesApi, AlertRulesView } from "../contracts/alertrules";
import type { AlertLevel } from "../contracts/common";
import type { AlertSignal } from "../contracts/overview";
import { PACK } from "./academies-data";
import { ALERT_SEEDS, isDismissed, seedLeaf } from "./alerts-data";
import type { FixtureRuntime } from "./runtime";
import { triageTimesShared } from "./shows";

/*
 * The rules behind the alerts (ALERTS domain, board CcAlerts "Alert rules"), on sample data. Read
 * only: a rule is the platform's and the authority's pack's. The open count is the caller's own
 * view (in reach, on the authority's links), the same count the list's tabs make.
 */

/** In the order the sheet lists them: the most serious signals first. */
const SIGNALS: readonly AlertSignal[] = [
  "safeguarding_alert",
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
  "unlicensed_operator",
  "complaint_logged",
  "weather_alert",
]);

const RANK: Record<AlertLevel, number> = { serious: 0, warning: 1, info: 2 };

export function alertRulesFixture(rt: FixtureRuntime): AlertRulesApi {
  return {
    getAlertRules: () =>
      rt.read("getAlertRules", (): AlertRulesView => {
        const caller = rt.caller("alerts");
        const { world, official } = caller;
        const shared = triageTimesShared(rt.state);
        const seeds = ALERT_SEEDS.filter((a) => official.leaves.includes(seedLeaf(a)));
        const rules = SIGNALS.filter((s) => shared || s !== "safeguarding_alert").map(
          (signal): AlertRuleRow => {
            const own = ALERT_SEEDS.filter((a) => a.signal === signal);
            const levels = [...new Set(own.map((a) => a.level))].sort((a, b) => RANK[a] - RANK[b]);
            return {
              signal,
              levels: levels.length
                ? levels
                : signal === "licence_lapsed"
                  ? ["serious"]
                  : ["warning"],
              rule: {
                key: signal,
                ...(signal === "sessions_below_ratio" ? { params: { pct: 5 } } : {}),
              },
              cadence: LIVE.has(signal) ? "live" : "nightly",
              ...(signal === "sessions_below_ratio"
                ? {
                    standardKey: "health_safety.sessions_within_ratio" as const,
                    packVersion: PACK.version,
                  }
                : {}),
              open: seeds.filter((a) => a.signal === signal && !isDismissed(rt.state, a)).length,
              ...(signal === "safeguarding_alert"
                ? { restrictedTo: "safeguarding_lead" as const }
                : {}),
            };
          },
        );
        return {
          rules,
          nightlyAt: world.workedOutAt.slice(11, 16),
          workedOutAt: world.workedOutAt,
        };
      }),
  };
}
