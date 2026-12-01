import { describe, expect, it } from "vitest";

import { AUDIT_ACTIONS } from "@academorix/audit";

import {
  GUEST_ROLE_FLAGGED_AUDIT_ACTION,
  guestRoleFlaggedAuditMessages,
  SESSIONS_ENDED_AUDIT_ACTION,
  sessionsEndedAuditMessages,
} from "../actions/org-security-audit";

/* The audit lines an organization's sign-in rules leave in its academies (org-security-audit.ts). */

const AT = "2026-11-28T09:15:00.000Z";
const roots = new Map([
  ["ten_dubai", "root"],
  ["ten_abudhabi", "root.ad"],
  ["ten_noroot", ""],
]);

describe("Sign everyone out now", () => {
  const lines = sessionsEndedAuditMessages({
    accountId: "acc_elite",
    actorUserId: "usr_mariam",
    actorRole: "admin",
    roots,
    at: AT,
    requestId: "evt_1",
  });

  it("leaves one line per academy with a root, ids only", () => {
    expect(lines.map((l) => l.tenantId)).toEqual(["ten_abudhabi", "ten_dubai"]);
    for (const l of lines) {
      expect(l).toMatchObject({
        action: SESSIONS_ENDED_AUDIT_ACTION,
        actor: { userId: "usr_mariam", role: "admin", personId: null },
        target: {
          type: "user",
          id: "usr_mariam",
          label: null,
          parent: { type: "organization", id: "acc_elite" },
        },
        changes: [],
        reason: null,
        occurredAt: AT,
      });
      expect(JSON.stringify(l)).not.toMatch(/@|Mariam|Saleh/);
    }
  });

  it("seals a retry of the same press once per academy", () => {
    const again = sessionsEndedAuditMessages({
      accountId: "acc_elite",
      actorUserId: "usr_mariam",
      actorRole: "admin",
      roots,
      at: AT,
      requestId: "evt_2",
    });
    expect(again.map((l) => l.dedupeKey)).toEqual(lines.map((l) => l.dedupeKey));
  });

  it("an organization with no academy has nowhere to write", () => {
    expect(
      sessionsEndedAuditMessages({
        accountId: "acc_elite",
        actorUserId: "usr_mariam",
        actorRole: "owner",
        roots: new Map(),
        at: AT,
        requestId: "evt_3",
      }),
    ).toEqual([]);
  });
});

describe("a guest found holding an owner or admin role", () => {
  it("leaves one line per academy, the system as actor and the guest as target", () => {
    const lines = guestRoleFlaggedAuditMessages({
      accountId: "acc_elite",
      guestUserId: "usr_auditor",
      roots,
      at: AT,
      requestId: "evt_4",
    });
    expect(lines).toHaveLength(2);
    for (const l of lines)
      expect(l).toMatchObject({
        action: GUEST_ROLE_FLAGGED_AUDIT_ACTION,
        actor: { userId: null, role: "system" },
        target: {
          type: "user",
          id: "usr_auditor",
          parent: { type: "organization", id: "acc_elite" },
        },
      });
  });
});

describe("the catalogue", () => {
  it("knows both actions", () => {
    expect(Object.keys(AUDIT_ACTIONS)).toEqual(
      expect.arrayContaining([SESSIONS_ENDED_AUDIT_ACTION, GUEST_ROLE_FLAGGED_AUDIT_ACTION]),
    );
  });
});
