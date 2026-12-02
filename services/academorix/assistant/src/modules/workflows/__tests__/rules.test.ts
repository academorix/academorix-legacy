import { describe, expect, it } from "vitest";

import { specialTerms } from "../../capabilities/functions/checks.function";
import {
  eligible,
  hasSomethingToSay,
  INBOX_BODY_MAX,
  isWorkflowKind,
  periodKey,
  WORKFLOW_COPY,
  WORKFLOW_FLAG,
  WORKFLOW_KINDS,
  workflowIntents,
} from "../functions/rules.function";

/*
 * Scheduled AI workflows (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 9): the pure rules —
 * periods (idempotency), eligibility, "nothing to say" means no call, and notification copy
 * whose push never carries a child's name or any detail.
 */

describe("workflow kinds and flags", () => {
  it("each workflow has its own ai.workflows.* flag", () => {
    expect(new Set(WORKFLOW_KINDS.map((k) => WORKFLOW_FLAG[k])).size).toBe(WORKFLOW_KINDS.length);
    for (const k of WORKFLOW_KINDS) expect(WORKFLOW_FLAG[k]).toMatch(/^ai\.workflows\./);
    expect(isWorkflowKind("coach_brief")).toBe(true);
    expect(isWorkflowKind("term_report")).toBe(false);
  });
});

describe("periodKey", () => {
  it("the brief is per UTC day", () => {
    expect(periodKey("coach_brief", new Date("2026-11-12T04:00:00Z"))).toBe("2026-11-12");
    expect(periodKey("coach_brief", new Date("2026-11-12T23:59:59Z"))).toBe("2026-11-12");
  });

  it("the weekly summary is per ISO week (a re-run in the same week sends nothing)", () => {
    expect(periodKey("family_weekly", new Date("2026-11-15T15:00:00Z"))).toBe("2026-W46");
    expect(periodKey("family_weekly", new Date("2026-11-09T00:00:00Z"))).toBe("2026-W46");
    expect(periodKey("family_weekly", new Date("2026-11-16T00:00:00Z"))).toBe("2026-W47");
    // ISO year boundaries: 1 Jan 2027 is a Friday, still in 2026's week 53.
    expect(periodKey("family_weekly", new Date("2027-01-01T12:00:00Z"))).toBe("2026-W53");
    expect(periodKey("family_weekly", new Date("2026-01-01T12:00:00Z"))).toBe("2026-W01");
  });
});

describe("eligibility and facts", () => {
  it("the brief is for staff, the weekly summary for guardians", () => {
    expect(eligible("coach_brief", { staff: true, family: false })).toBe(true);
    expect(eligible("coach_brief", { staff: false, family: true })).toBe(false);
    expect(eligible("family_weekly", { staff: false, family: true })).toBe(true);
    expect(eligible("family_weekly", { staff: true, family: false })).toBe(false);
  });

  it("no sessions or no consented children: nothing to say, so no model call", () => {
    expect(hasSomethingToSay("coach_brief", { today: [], nextSevenDays: [] })).toBe(false);
    expect(hasSomethingToSay("coach_brief", { today: [{}], nextSevenDays: [] })).toBe(true);
    expect(hasSomethingToSay("coach_brief", { today: [], nextSevenDays: [{}] })).toBe(true);
    expect(hasSomethingToSay("family_weekly", { children: [], childrenWithoutAiConsent: 2 })).toBe(
      false,
    );
    expect(hasSomethingToSay("family_weekly", { children: [{}] })).toBe(true);
    expect(hasSomethingToSay("family_weekly", null)).toBe(false);
  });
});

describe("workflowIntents", () => {
  const base = {
    recipientUserId: "usr_0000000001",
    periodKey: "2026-W46",
    draftId: "aid_0000000001",
    text: "Layla has two sessions this week: Monday 17:00 and Wednesday 17:00.",
  };

  it("an inbox row with the text (in-app only) and a push that only says it is ready", () => {
    const [inbox, push] = workflowIntents({ ...base, kind: "family_weekly", locale: "en" });
    expect(inbox).toMatchObject({
      category: "schedule",
      kind: "ai_weekly_ready",
      channels: ["in_app"],
      body: base.text,
      data: { draftId: base.draftId, periodKey: "2026-W46" },
    });
    expect(push).toMatchObject({
      channels: ["push"],
      title: "Your weekly summary is ready",
      body: "Open Academorix to read it.",
    });
    // The push carries nothing from the text: no name, no time.
    expect(`${push!.title} ${push!.body}`).not.toMatch(/Layla|17:00|Monday/);
    expect(inbox!.dedupeKey).not.toBe(push!.dedupeKey);
    expect(inbox!.dedupeKey).toContain("2026-W46");
  });

  it("push copy in every language is generic: no placeholders, no special-category words", () => {
    for (const k of WORKFLOW_KINDS)
      for (const l of ["en", "ar", "ru"] as const) {
        const c = WORKFLOW_COPY[k][l];
        for (const t of [c.pushTitle, c.pushBody, c.inboxTitle]) {
          expect(t).not.toMatch(/[{}]/);
          expect(specialTerms(t)).toEqual([]);
        }
      }
    const [, push] = workflowIntents({ ...base, kind: "coach_brief", locale: "ar" });
    expect(push!.title).toBe(WORKFLOW_COPY.coach_brief.ar.pushTitle);
    const [, other] = workflowIntents({ ...base, kind: "coach_brief", locale: "xx" });
    expect(other!.title).toBe(WORKFLOW_COPY.coach_brief.en.pushTitle);
  });

  it("caps the inbox body", () => {
    const [inbox] = workflowIntents({
      ...base,
      kind: "coach_brief",
      locale: "en",
      text: "x".repeat(5_000),
    });
    expect([...inbox!.body].length).toBe(INBOX_BODY_MAX);
  });
});
