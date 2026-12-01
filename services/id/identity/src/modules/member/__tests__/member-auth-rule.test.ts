import { describe, expect, it } from "vitest";

import {
  MEMBER_AUTH_PURPOSES,
  memberAuthReadOnly,
  memberAuthRefusal,
  memberAuthSystem,
  WRITE_PURPOSES,
} from "../functions/member-auth-rule.function";

/* C10: a person's request can never borrow another member's grants. */
describe("memberAuthRefusal", () => {
  it("refuses any call that carries AuthData (a person's request)", () => {
    for (const p of MEMBER_AUTH_PURPOSES) expect(memberAuthRefusal(p, true)).not.toBeNull();
  });

  it("serves a system job for an allow-listed purpose only", () => {
    for (const p of MEMBER_AUTH_PURPOSES)
      expect(memberAuthRefusal(p, false, WRITE_PURPOSES.includes(p))).toBeNull();
    for (const p of ["", "export", "ai.workflow.term_reports", "AI.WORKFLOW.COACH_BRIEF"])
      expect(memberAuthRefusal(p, false)).toBe("unknown purpose");
  });
});

/* ACA-2718: a linked chat's turns read only; the approved write is the one exception. */
describe("memberAuthReadOnly", () => {
  it("every workflow purpose and a chat turn are read-only", () => {
    for (const p of [
      "ai.workflow.coach_brief",
      "ai.workflow.family_weekly",
      "ai.workflow.term_report",
      "ai.channel.linked_member",
    ])
      expect(memberAuthReadOnly(p)).toBe(true);
  });

  it("only the approved chat write is issued without the mark, and it is an allow-listed purpose", () => {
    expect(WRITE_PURPOSES).toEqual(["ai.channel.approved_write"]);
    expect(memberAuthReadOnly("ai.channel.approved_write")).toBe(false);
    for (const p of WRITE_PURPOSES) expect(MEMBER_AUTH_PURPOSES).toContain(p);
    // An unknown purpose is refused before this is asked; it would still read only.
    expect(memberAuthReadOnly("ai.channel.approved_writes")).toBe(true);
  });

  it("a chat purpose is still refused inside a person's request", () => {
    expect(memberAuthRefusal("ai.channel.linked_member", true)).not.toBeNull();
    expect(memberAuthRefusal("ai.channel.approved_write", true)).not.toBeNull();
  });

  it("audits a chat purpose under the chat channel's name", () => {
    expect(memberAuthSystem("ai.channel.linked_member")).toBe("Academorix Assistant chat channel");
    expect(memberAuthSystem("ai.workflow.coach_brief")).toBe("Academorix AI workflows");
  });
});

/* ACA-2718 verify D2: identity never hands out a write session on a system caller's word alone. */
describe("memberAuthRefusal: the approved write's grant", () => {
  it("a write purpose without its one-use grant is refused, whoever asks", () => {
    for (const p of WRITE_PURPOSES) {
      expect(memberAuthRefusal(p, false)).toBe("an approved write needs its grant");
      expect(memberAuthRefusal(p, false, false)).toBe("an approved write needs its grant");
      expect(memberAuthRefusal(p, true, true)).toBe("member AuthData is for system jobs only");
    }
  });

  it("a read purpose never takes a grant (no read session dressed up as a write)", () => {
    for (const p of MEMBER_AUTH_PURPOSES.filter((x) => !WRITE_PURPOSES.includes(x)))
      expect(memberAuthRefusal(p, false, true)).toBe("a grant is for an approved write only");
  });
});
