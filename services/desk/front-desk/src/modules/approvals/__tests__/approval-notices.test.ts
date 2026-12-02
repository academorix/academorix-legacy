import { describe, expect, it } from "vitest";

import {
  approverIntents,
  approversScope,
  requesterIntents,
} from "../functions/approval-notices.function";

/* Approval notices: the right approvers, kind only, and nobody hears about their own action. */

const AT = "2026-11-11T10:00:00.000Z";
const [REQUESTER, OWNER, ADMIN] = ["usr_requester", "usr_owner", "usr_admin"];

describe("who is told a request was raised", () => {
  it("a scoped request asks for approvers covering its scope; a tenant-wide one for the academy root", async () => {
    let lookups = 0;
    const root = async () => {
      lookups++;
      return "root";
    };
    expect(await approversScope("root.branch_a.team_1", root)).toBe("root.branch_a.team_1");
    expect(lookups).toBe(0);
    // No scope: only a grant on the root covers it, so a branch-scoped approver is not told.
    expect(await approversScope(null, root)).toBe("root");
    expect(await approversScope(undefined, root)).toBe("root");
    expect(await approversScope("", root)).toBe("root");
    expect(lookups).toBe(3);
  });

  it("tells each approver once and never the person who raised it", () => {
    const intents = approverIntents({
      approvalId: "leave:apr_1",
      kind: "leave",
      holderUserIds: [OWNER, REQUESTER, ADMIN, OWNER],
      requesterUserId: REQUESTER,
      at: AT,
    });
    expect(intents.map((i) => i.recipientUserId).sort()).toEqual([ADMIN, OWNER].sort());
    expect(new Set(intents.map((i) => i.dedupeKey)).size).toBe(2);
    for (const i of intents) {
      expect(i).toMatchObject({ category: "staff", kind: "approval_requested" });
      expect(i.data).toEqual({ approvalId: "leave:apr_1", kind: "leave" });
      // Kind only: nothing about who asked or why.
      expect(i.title + i.body).not.toMatch(/usr_|wedding|leave/i);
    }
  });

  it("tells nobody when the requester is the only approver", () => {
    expect(
      approverIntents({
        approvalId: "leave:apr_2",
        kind: "leave",
        holderUserIds: [REQUESTER],
        requesterUserId: REQUESTER,
        at: AT,
      }),
    ).toEqual([]);
  });
});

describe("who is told a request was decided", () => {
  it("tells the requester the outcome, never the decider and never a request without one", () => {
    const intents = requesterIntents(
      [
        { id: "leave:apr_1", requestedBy: REQUESTER, outcome: "approved" },
        // The owner decided their own request: no notice.
        { id: "discount:apr_2", requestedBy: OWNER, outcome: "declined" },
        // Raised by the system (no requester).
        { id: "refund:apr_3", requestedBy: null, outcome: "approved" },
      ],
      OWNER,
      AT,
    );
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatchObject({
      category: "staff",
      kind: "approval_decided",
      recipientUserId: REQUESTER,
      data: { approvalId: "leave:apr_1", outcome: "approved" },
    });
  });
});
