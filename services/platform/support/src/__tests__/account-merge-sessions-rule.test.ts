import { describe, expect, it } from "vitest";

import {
  MERGE_SESSION_END_REASON,
  mergedSessionAuditInput,
  mergedSideOf,
} from "../modules/support/functions/account-merge-sessions";

/*
 * ACA-3117: which of a merged account's support sessions end, and the audit line each one gets. Pure;
 * the rows themselves: account-merge-sessions.test.ts.
 */
describe("account merge: support sessions (rules)", () => {
  const B = "usr_merged";

  it("B on either side of a session is that side; a session without B is none", () => {
    expect(mergedSideOf({ memberUserId: B, operatorUserId: "usr_op" }, B)).toBe("member");
    expect(mergedSideOf({ memberUserId: "usr_m", operatorUserId: B }, B)).toBe("operator");
    expect(mergedSideOf({ memberUserId: "usr_kept", operatorUserId: "usr_op" }, B)).toBeNull();
  });

  it("audits each ended session as support_session.ended, ids only, stable per session and merge", () => {
    const input = mergedSessionAuditInput(
      { sessionId: "ims_1", grantId: "sag_1", side: "operator" },
      "academy_root",
      "m-1",
    );
    expect(input).toMatchObject({
      action: "support_session.ended",
      scopePath: "academy_root",
      target: {
        type: "support_session",
        id: "ims_1",
        parent: { type: "support_grant", id: "sag_1" },
      },
      dedupeKey: "support.session-merged:ims_1:m-1",
    });
    expect(input.changes).toEqual(
      expect.arrayContaining([
        { field: "status", before: "active", after: "ended", class: "public" },
        { field: "endReason", after: MERGE_SESSION_END_REASON, class: "internal" },
        { field: "mergedSide", after: "operator", class: "internal" },
      ]),
    );
    // Never a name, an address or a reason: only ids and fixed words.
    const text = JSON.stringify(input);
    expect(text).not.toMatch(/@|Reem|Sam/);
    expect(MERGE_SESSION_END_REASON).toBe("account_merged");
  });
});
