import { describe, expect, it } from "vitest";

import {
  coachesOf,
  isTermKey,
  termIntents,
  termPeriod,
} from "../functions/term-reports-rule.function";

/* Term report drafts (plan ai-full-scope §11), the pure rules. */

describe("term reports", () => {
  it("term keys are short and plain", () => {
    expect(isTermKey("2026-T1")).toBe(true);
    expect(isTermKey("2026-27-S1")).toBe(true);
    expect(isTermKey("autumn")).toBe(false);
    expect(isTermKey("2026-T1; drop table")).toBe(false);
    expect(termPeriod("2026-T1", "u-1")).toBe("2026-T1:u-1");
  });

  it("drafts go to head coaches and coaches of active teams only", () => {
    const m = coachesOf([
      {
        teamId: "t1",
        status: "active",
        coaches: [
          { userId: "usr_h", role: "head_coach" },
          { userId: "usr_a", role: "assistant" },
          { userId: null, role: "coach" },
        ],
      },
      { teamId: "t2", status: "active", coaches: [{ userId: "usr_h", role: "coach" }] },
      { teamId: "t3", status: "archived", coaches: [{ userId: "usr_x", role: "head_coach" }] },
    ]);
    expect([...m.entries()]).toEqual([["usr_h", ["t1", "t2"]]]);
  });

  it("the coach's 'ready to review': the push names no child; both deduped on the term", () => {
    for (const locale of ["en", "ar", "ru"]) {
      const [inbox, push] = termIntents({
        coachUserId: "usr_h",
        termKey: "2026-T1",
        count: 12,
        locale,
      });
      expect(inbox!.channels).toEqual(["in_app"]);
      expect(push!.channels).toEqual(["push"]);
      expect(push!.kind).toBe("ai_term_drafts_ready");
      expect(push!.body).not.toMatch(/12|Maya/);
      expect(push!.title).not.toMatch(/12|Maya/);
      expect(push!.dedupeKey).toBe("ai-term-reports:2026-T1:usr_h:push");
      expect(inbox!.recipientUserId).toBe("usr_h");
    }
  });
});
