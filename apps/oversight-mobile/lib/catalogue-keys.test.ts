import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import ar from "@academorix/i18n/locales/ar/oversight.json";
import en from "@academorix/i18n/locales/en/oversight.json";
import ru from "@academorix/i18n/locales/ru/oversight.json";
import { describe, expect, it } from "vitest";

/*
 * Every word the app shows is in English, Arabic and Russian (the three languages it offers,
 * lib/locales.ts). The app reads keys two ways: a literal (`t("oversight.mobile.map.label")`) and a
 * prefix filled at runtime (`td(\`oversight.visit.status.${status}\`)`); both are checked here, the
 * prefixes against every value the contract allows.
 */

const app = fileURLToPath(new URL("..", import.meta.url));
const catalogues: Record<string, Record<string, string>> = { en, ar, ru };

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [readFileSync(path, "utf8")] : [];
  });
}

const code = ["app", "components", "lib"].flatMap((d) => sources(join(app, d))).join("\n");
const literal = [
  ...new Set([...code.matchAll(/"(oversight\.[a-zA-Z0-9_.]+[a-zA-Z0-9_])"/g)].map((m) => m[1]!)),
]
  // Prefixes of a runtime key (`oversight.band.${…}`) end with a dot and are not keys.
  .filter((k) => !k.endsWith("."));

const RUNTIME: Record<string, readonly string[]> = {
  "oversight.visit.status.": ["planned", "next", "on_site", "done", "cancelled"],
  "oversight.visit.kind.": ["planned", "unannounced", "follow_up", "renewal", "thematic"],
  "oversight.licence.status.": [
    "licensed",
    "conditions",
    "expiring",
    "lapsed",
    "paused",
    "suspended",
    "revoked",
    "applicant",
  ],
  "oversight.band.standards.": ["meets", "improving", "below", "provisional", "none"],
  "oversight.band.compliance.": ["meets", "improving", "below", "provisional", "none"],
  "oversight.role.": [
    "chairman",
    "head_of_licensing",
    "inspector",
    "safeguarding_lead",
    "analyst",
    "technical_director",
    "call_centre",
    "auditor",
  ],
  "oversight.language.": ["en", "ar", "ru"],
  // The official's home (M3, ACA-1331).
  "oversight.mobile.brief.": ["visits", "approvals", "alerts", "cases", "requests", "evidence"],
  "oversight.auth.stepUp.why.": [
    "named_record",
    "approval",
    "export_sensitive",
    "security_setting",
    "second_factor",
  ],
  "oversight.approvalText.": [
    "approve_request",
    "change_standard",
    "close_case",
    "fine",
    "measure",
    "notice",
    "publish_pack",
    "suspension",
    "warning",
  ],
  "oversight.approvals.governs.": [
    "notice",
    "warning",
    "fine",
    "measure",
    "suspension",
    "close_case",
    "approve_request",
    "change_standard",
    "publish_pack",
  ],
  "oversight.approvals.state.": ["pending", "approved", "declined", "withdrawn", "expired"],
  "oversight.approvals.stepStatus.": ["approved", "declined", "next", "later", "not_reached"],
  "oversight.approvals.refused.": [
    "same_approver",
    "not_your_step",
    "approval_closed",
    "approval_expired",
    "other",
  ],
  "oversight.access.step.": ["appeals_committee", "second_approver"],
  "oversight.access.role.": ["reviewer", "approver"],
  "oversight.alerts.title.": [
    "appeal_decision_due",
    "licence_expiring",
    "licence_lapsed",
    "report_late",
    "weather_alert",
    "sessions_below_ratio",
    "corrective_overdue",
    "credential_expired",
    "safeguarding_alert",
    "immediate_danger",
    "evidence_overdue",
    "complaint_logged",
    "unlicensed_operator",
  ],
  "oversight.alerts.detail.": [
    "appeal_decision_due",
    "licence_expiring",
    "licence_lapsed",
    "report_late",
    "weather_alert",
    "sessions_below_ratio",
    "corrective_overdue",
    "credential_expired",
    "safeguarding_alert",
    "immediate_danger",
    "evidence_overdue",
    "complaint_logged",
    "unlicensed_operator",
    "corrective_overdue_case",
  ],
  "oversight.level.": ["serious", "warning", "info"],
  "oversight.alerts.reason.": [
    "handled_in_case",
    "figures_wrong",
    "not_a_risk",
    "other",
    "figures_wrong.hint",
    "not_a_risk.hint",
    "other.hint",
  ],
  "oversight.alerts.dismiss.": ["next_week", "only_if_worse"],
};
const runtime = Object.entries(RUNTIME).flatMap(([prefix, values]) =>
  values.map((v) => prefix + v),
);
const terms = Object.keys(en).filter((k) => k.startsWith("oversight.term."));

describe("the app's words", () => {
  it("finds the keys the app reads", () => {
    expect(literal.length).toBeGreaterThan(50);
  });

  for (const [lang, catalogue] of Object.entries(catalogues))
    it(`has every key the app reads in ${lang}`, () => {
      const missing = [...literal, ...runtime, ...terms].filter((k) => !catalogue[k]?.trim());
      expect(missing).toEqual([]);
    });

  it("reads each runtime prefix from the source", () => {
    for (const prefix of [
      "oversight.visit.status.",
      "oversight.visit.kind.",
      "oversight.licence.status.",
      "oversight.role.",
      "oversight.language.",
      "oversight.mobile.brief.",
      "oversight.auth.stepUp.why.",
      "oversight.approvalText.",
      "oversight.approvals.governs.",
      "oversight.approvals.state.",
      "oversight.approvals.stepStatus.",
      "oversight.approvals.refused.",
      "oversight.access.step.",
      "oversight.access.role.",
      "oversight.alerts.title.",
      "oversight.alerts.detail.",
      "oversight.level.",
      "oversight.alerts.reason.",
      "oversight.alerts.dismiss.",
    ])
      expect(code).toContain(`\`${prefix}\${`);
  });
});
