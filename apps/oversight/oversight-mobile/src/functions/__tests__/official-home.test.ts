import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { ApprovalStep, PendingAction } from "@academorix/oversight-api";
import { createFixtureOversightApi } from "@academorix/oversight-api/fixture";
import { describe, expect, it } from "vitest";

import {
  alertActions,
  alertDetailKey,
  alertValues,
  alertWhere,
  briefTarget,
  hasWebOnlyLines,
} from "../alerts.function";
import {
  approvalRefusalOf,
  daysLeft,
  decisionFrom,
  decisionOutcome,
  expiresToday,
  isEndedRefusal,
  nextStep,
  reasonProblem,
  roleKey,
  stepStatus,
} from "../approvals.function";
import {
  asksForStepUp,
  cleanStepUpCode,
  stepUpMinutes,
  stepUpWhyFrom,
  stepUpWhyOf,
} from "../step-up.function";

/*
 * The official's home on the phone (M3, ACA-1331): the rules of the brief, the approvals, the step-up
 * and the alerts, in node. The screens only word what these say.
 */

/** The sample world, signed in as its first official of a role. */
async function signedIn(role: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId: "auth_nysa" });
  const demo = api.demo;
  if (!demo) throw new Error("the fixture has a demo extension");
  const official = (await demo.listDemoOfficials()).find((o) => o.role === role);
  if (!official) throw new Error(`no ${role}`);
  await demo.signInAs({ officialId: official.id, idempotencyKey: `sign-in-${role}` });
  return api;
}

const step = (over: Partial<ApprovalStep>): ApprovalStep => ({
  index: 0,
  approverRole: "head_of_licensing",
  state: "waiting",
  current: false,
  ...over,
});

const approval = (over: Partial<PendingAction> = {}): PendingAction =>
  ({
    approvalId: "apr_1",
    state: "pending",
    expiresAt: "2026-11-30T12:00:00Z",
    steps: [step({ index: 0, state: "approved" }), step({ index: 1, current: true })],
    ...over,
  }) as PendingAction;

describe("the step-up", () => {
  it("reads a refusal for a fresh code by its shape, with the purpose it names", () => {
    const refusal = {
      code: "permission_denied",
      reason: "reauth_required",
      details: [{ field: "purpose", message: "approval" }],
    };
    expect(asksForStepUp(refusal)).toBe(true);
    expect(stepUpWhyOf(refusal)).toBe("approval");
    expect(stepUpWhyOf({ reason: "reauth_required", details: [] })).toBe("security_setting");
    expect(stepUpWhyOf({ reason: "second_factor_required" })).toBe("second_factor");
    expect(asksForStepUp({ code: "permission_denied", reason: "not_your_step" })).toBe(false);
    expect(asksForStepUp(null)).toBe(false);
    expect(asksForStepUp("reauth_required")).toBe(false);
  });

  it("never takes a purpose it does not know from an address", () => {
    expect(stepUpWhyFrom("approval")).toBe("approval");
    expect(stepUpWhyFrom("drop_tables")).toBe("security_setting");
    expect(stepUpWhyFrom(undefined)).toBe("security_setting");
  });

  it("keeps six digits of what was typed, in Latin digits", () => {
    expect(cleanStepUpCode("123 456")).toBe("123456");
    expect(cleanStepUpCode("١٢٣٤٥٦")).toBe("123456");
    expect(cleanStepUpCode("۱۲۳-۴۵۶")).toBe("123456");
    expect(cleanStepUpCode("12345678")).toBe("123456");
    expect(cleanStepUpCode("abc")).toBe("");
  });

  it("says the window in whole minutes, never under one", () => {
    expect(stepUpMinutes(600)).toBe(10);
    expect(stepUpMinutes(20)).toBe(1);
    expect(stepUpMinutes(undefined)).toBe(10);
  });

  it("reads the window from the session of a sample official", async () => {
    const api = await signedIn("head_of_licensing");
    const session = await api.getSession();
    expect(stepUpMinutes(session.auth.lifetimes.stepUpSeconds)).toBeGreaterThanOrEqual(1);
  });
});

describe("the approvals", () => {
  const now = "2026-11-28T09:00:00Z";

  it("counts the days left up, and none once it is closed", () => {
    expect(daysLeft(approval(), now)).toBe(3);
    expect(daysLeft(approval({ expiresAt: "2026-11-28T10:00:00Z" }), now)).toBe(1);
    expect(daysLeft(approval({ expiresAt: "2026-11-27T10:00:00Z" }), now)).toBe(0);
    expect(daysLeft(approval({ state: "approved" }), now)).toBeNull();
  });

  it("marks an approval that runs out on the server's day", () => {
    expect(expiresToday(approval({ expiresAt: "2026-11-28T23:00:00Z" }), "2026-11-28")).toBe(true);
    expect(expiresToday(approval(), "2026-11-28")).toBe(false);
    expect(
      expiresToday(approval({ state: "expired", expiresAt: "2026-11-01T00:00:00Z" }), "2026-11-28"),
    ).toBe(false);
  });

  it("finds the step that decides now and words each step", () => {
    const a = approval();
    expect(nextStep(a)?.index).toBe(1);
    expect(stepStatus(a, a.steps[0]!)).toBe("approved");
    expect(stepStatus(a, a.steps[1]!)).toBe("next");
    expect(stepStatus(a, step({ index: 2 }))).toBe("later");
    expect(stepStatus(approval({ state: "withdrawn" }), step({ index: 2 }))).toBe("not_reached");
    expect(nextStep(approval({ state: "declined" }))).toBeUndefined();
  });

  it("says what a decision did from the server's answer", () => {
    expect(decisionOutcome({ state: "pending" })).toBe("next");
    expect(decisionOutcome({ state: "declined" })).toBe("declined");
    expect(decisionOutcome({ state: "approved", application: { state: "applied", at: now } })).toBe(
      "applied",
    );
    expect(
      decisionOutcome({
        state: "approved",
        application: { state: "not_applied", at: now, reason: "moved_on" },
      }),
    ).toBe("not_applied");
    expect(decisionOutcome({ state: "expired" })).toBe("closed");
  });

  it("checks a reason before it is sent", () => {
    expect(reasonProblem("decline", "too short")).toBe("reason_needed");
    expect(reasonProblem("decline", "The fine is out of proportion to the finding.")).toBeNull();
    expect(reasonProblem("approve", "")).toBeNull();
    expect(reasonProblem("approve", "x".repeat(501))).toBe("too_long");
    expect(reasonProblem("decline", "The child was born on 12/03/2015, see the file.")).toBe(
      "names_person",
    );
  });

  it("tells the refusals apart by their shape", () => {
    expect(approvalRefusalOf({ code: "failed_precondition", reason: "same_approver" })).toBe(
      "same_approver",
    );
    expect(approvalRefusalOf({ code: "permission_denied", reason: "not_your_step" })).toBe(
      "not_your_step",
    );
    expect(approvalRefusalOf({ code: "aborted", reason: "stale_revision" })).toBe("stale_revision");
    expect(approvalRefusalOf({ code: "invalid_argument", details: [{ field: "reason" }] })).toBe(
      "reason",
    );
    expect(approvalRefusalOf({ code: "unavailable" })).toBe("other");
    expect(isEndedRefusal("approval_expired")).toBe(true);
    expect(isEndedRefusal("not_your_step")).toBe(false);
  });

  it("reads a decision from an address and the words of a role", () => {
    expect(decisionFrom("approve")).toBe("approve");
    expect(decisionFrom("delete")).toBeNull();
    expect(roleKey("second_approver")).toBe("oversight.access.step.second_approver");
    expect(roleKey("approver")).toBe("oversight.access.role.approver");
    expect(roleKey("chairman")).toBe("oversight.role.chairman");
  });
});

describe("the alerts and the brief", () => {
  it("formats an alert's values: numbers stay numbers, dates read as dates, no place", () => {
    const values = alertValues(
      { days: 12, date: "2026-12-06", areaId: "area_1", caseId: "C-12" },
      (d) => `[${d}]`,
    );
    expect(values).toEqual({
      renewal: "not_started",
      place: "",
      days: 12,
      date: "[2026-12-06]",
      caseId: "C-12",
    });
  });

  it("says only that a restricted alert exists", () => {
    const restricted = {
      restricted: true,
      academy: null,
      signal: "safeguarding_alert" as const,
      params: { count: 1 },
    };
    expect(alertWhere(restricted)).toEqual({ kind: "restricted" });
    expect(alertDetailKey(restricted)).toBe("oversight.alerts.restricted");
    expect(
      alertWhere({
        restricted: false,
        academy: null,
        signal: "weather_alert",
        params: { count: 4 },
      }),
    ).toEqual({ kind: "academies", count: 4 });
    expect(
      alertDetailKey({
        restricted: false,
        signal: "corrective_overdue",
        params: { caseId: "C-1" },
      }),
    ).toBe("oversight.alerts.detail.corrective_overdue_case");
  });

  it("never dismisses on the phone: an alert the official may dismiss points to the console", () => {
    const can = { acknowledge: true, assign: false, dismiss: true };
    expect(alertActions({ can, acknowledged: null })).toEqual({
      acknowledge: true,
      dismissOnConsole: true,
    });
    expect(Object.keys(alertActions({ can, acknowledged: null }))).not.toContain("dismiss");
    expect(
      alertActions({
        can: { acknowledge: false, assign: true, dismiss: false },
        acknowledged: null,
      }),
    ).toEqual({ acknowledge: false, dismissOnConsole: false });
    // The phone has no dismiss sheet to open (board OversightOfficialHome frame 5).
    const sheet = fileURLToPath(new URL("../../app/alert/dismiss.tsx", import.meta.url));
    expect(existsSync(sheet)).toBe(false);
  });

  it("offers acknowledge once, as the row says", async () => {
    const api = await signedIn("head_of_licensing");
    const page = await api.listAlerts({ tab: "open" });
    expect(page.items.some((a) => a.can.dismiss)).toBe(true);
    for (const alert of page.items) {
      const actions = alertActions(alert);
      expect(actions.acknowledge).toBe(alert.can.acknowledge && !alert.acknowledged);
      expect(actions.dismissOnConsole).toBe(alert.can.dismiss);
    }
  });

  it("opens approvals and alerts on the phone and leaves the rest to the web", () => {
    expect(briefTarget("approvals")).toBe("/approvals");
    expect(briefTarget("alerts")).toBe("/alerts");
    expect(briefTarget("visits")).toBe("visits");
    expect(briefTarget("cases")).toBeNull();
    expect(hasWebOnlyLines([{ kind: "approvals", count: 1, urgent: false }])).toBe(false);
    expect(hasWebOnlyLines([{ kind: "evidence", count: 2, urgent: false }])).toBe(true);
  });

  it("is read from the sample world in one call, urgent first", async () => {
    const api = await signedIn("head_of_licensing");
    const brief = await api.getDayBrief();
    // An official who carries out no visits has no visits in the brief.
    expect(brief.visits).toBeNull();
    expect(brief.lines.every((l) => l.count > 0)).toBe(true);
    const urgent = brief.lines.map((l) => l.urgent);
    expect([...urgent].sort((x, y) => Number(y) - Number(x))).toEqual(urgent);
  });
});
