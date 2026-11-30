import { describe, expect, it } from "vitest";

import { MEMBER_AUTH_PURPOSES, memberAuthRefusal } from "../functions/member-auth-rule.function";

/* C10: a person's request can never borrow another member's grants. */
describe("memberAuthRefusal", () => {
  it("refuses any call that carries AuthData (a person's request)", () => {
    for (const p of MEMBER_AUTH_PURPOSES) expect(memberAuthRefusal(p, true)).not.toBeNull();
  });

  it("serves a system job for an allow-listed purpose only", () => {
    for (const p of MEMBER_AUTH_PURPOSES) expect(memberAuthRefusal(p, false)).toBeNull();
    for (const p of ["", "export", "ai.workflow.term_reports", "AI.WORKFLOW.COACH_BRIEF"])
      expect(memberAuthRefusal(p, false)).toBe("unknown purpose");
  });
});
