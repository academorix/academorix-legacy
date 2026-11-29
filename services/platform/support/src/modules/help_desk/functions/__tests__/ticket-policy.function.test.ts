import { describe, expect, it } from "vitest";

import { grant } from "../../../../../../../lib/testing";
import {
  replyNotice,
  seesTicket,
  statusAfterMessage,
  statusAfterResolve,
  validMessage,
} from "../ticket-policy.function";

const FILE = `fil_${"a".repeat(26)}`;

describe("support ticket lifecycle (row 2.50)", () => {
  it("an operator reply waits on the member; a member message reopens", () => {
    expect(statusAfterMessage("open", "operator")).toBe("waiting_on_member");
    expect(statusAfterMessage("waiting_on_member", "member")).toBe("open");
    expect(statusAfterMessage("resolved", "member")).toBe("open");
    expect(statusAfterMessage("open", "member")).toBe("open");
  });

  it("closed tickets refuse messages and resolution", () => {
    expect(() => statusAfterMessage("closed", "member")).toThrow(/closed/);
    expect(() => statusAfterMessage("closed", "operator")).toThrow(/closed/);
    expect(() => statusAfterResolve("closed")).toThrow(/closed/);
    expect(statusAfterResolve("waiting_on_member")).toBe("resolved");
  });

  it("validates bodies and attachments", () => {
    expect(validMessage("  thanks  ", null)).toEqual({ body: "thanks", fileRefs: [] });
    expect(validMessage("x", [FILE, FILE]).fileRefs).toEqual([FILE]);
    expect(() => validMessage("   ", null)).toThrow(/characters/);
    expect(() => validMessage("x".repeat(5001), null)).toThrow(/characters/);
    expect(() => validMessage("x", ["https://evil.test/a.png"])).toThrow(/uploaded/);
    const six = Array.from({ length: 6 }, (_, i) => `fil_${String(i).repeat(26)}`);
    expect(() => validMessage("x", six)).toThrow(/at most 5/);
  });

  it("members see their own tickets; owners and admins see the academy's", () => {
    const base = { tenantID: "ten_x", userID: "usr_me" };
    expect(seesTicket({ ...base, grants: [grant("coach", "a")] }, "usr_me")).toBe(true);
    expect(seesTicket({ ...base, grants: [grant("coach", "a")] }, "usr_other")).toBe(false);
    expect(seesTicket({ ...base, grants: [grant("admin", "a")] }, "usr_other")).toBe(true);
    expect(seesTicket({ ...base, grants: [grant("owner", "a")] }, "usr_other")).toBe(true);
  });

  it("the reply notice names the request, never the reply, in en / ar / ru", () => {
    for (const loc of ["en", "ar", "ru", null]) {
      const n = replyNotice(loc, "stk_1");
      expect(n.body).toContain("stk_1");
      expect(n.title.length).toBeGreaterThan(0);
    }
    expect(replyNotice("ar", "stk_1").title).not.toBe(replyNotice("en", "stk_1").title);
  });
});
