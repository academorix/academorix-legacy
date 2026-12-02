import { resolvePermissions, type AcademorixGrant } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import type { ActingFor } from "../auth-data";
import { toIamGrants } from "../grants";
import {
  FINANCIAL_TAG,
  guardDecision,
  isStrippedPermission,
  OPERATOR_SYSTEM_TAG,
  operatorFactorSatisfied,
  operatorSessionBlock,
  stripSpecialGrants,
} from "../support-access";

/*
 * Spec 046, Property 2 (effective permissions are bounded) and the middleware's decision table
 * (Property 1's "operator outside a session" half, 3.7's financial refusal).
 */

const acting = (special: boolean): ActingFor => ({
  operatorUserID: "usr_op",
  operatorName: "Support Agent",
  grantID: "sag_x",
  grantScope: "academy",
  sessionID: "ims_x",
  special,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
});

const roleGrant = (role: string, scopePath = "elite"): AcademorixGrant =>
  ({ id: `g_${role}`, subjectId: "usr_m", scopePath, role }) as AcademorixGrant;
const permGrant = (permission: string, scopePath = "elite"): AcademorixGrant =>
  ({ id: `g_${permission}`, subjectId: "usr_m", scopePath, permission }) as AcademorixGrant;

const ROLES = [
  "owner",
  "admin",
  "branch_manager",
  "head_coach",
  "coach",
  "front_desk",
  "finance",
  "medical",
  "dsl",
  "guardian",
];

describe("Stripping List", () => {
  it("names medical.*, safeguarding.*, cases.*, messages.oversee and the audit reveals", () => {
    for (const p of [
      "medical.profile.read",
      "medical.card.read",
      "safeguarding.cases.read",
      "cases.manage",
      "messages.oversee",
      "audit.reveal_special",
      "audit.reveal_pii",
    ])
      expect(isStrippedPermission(p)).toBe(true);
    for (const p of ["athletes.view", "messages.send", "audit.view", "teams.view"])
      expect(isStrippedPermission(p)).toBe(false);
  });

  it("every role, expanded and stripped, holds a subset of the role and nothing on the list", () => {
    for (const role of ROLES) {
      const before = resolvePermissions([roleGrant(role)], "elite.dubai");
      const after = resolvePermissions(stripSpecialGrants([roleGrant(role)]), "elite.dubai");
      expect(after.list().filter((p) => !before.mayHave(p as never))).toEqual([]);
      expect([...after.unconditional].filter((p) => !before.has(p as never))).toEqual([]);
      expect(after.list().filter(isStrippedPermission)).toEqual([]);
      // Nothing else is lost: every non-stripped permission survives.
      const lost = before
        .list()
        .filter((p) => !isStrippedPermission(p) && !after.mayHave(p as never));
      expect(lost).toEqual([]);
    }
  });

  it("conditional role permissions stay conditional after expansion", () => {
    const before = resolvePermissions([roleGrant("coach")], "elite.dubai.u10");
    const after = resolvePermissions(stripSpecialGrants([roleGrant("coach")]), "elite.dubai.u10");
    const lost = [...before.conditional.keys()].filter(
      (p) => !isStrippedPermission(p) && !after.mayHave(p),
    );
    expect(lost).toEqual([]);
    expect(after.mayHave("medical.card.read" as never)).toBe(false);
  });

  it("permission grants on the list are dropped; unknown roles fail closed", () => {
    const out = stripSpecialGrants([
      permGrant("medical.profile.read"),
      permGrant("athletes.view"),
      roleGrant("no_such_role"),
    ]);
    expect(out.map((g) => g.permission)).toEqual(["athletes.view"]);
  });

  it("toIamGrants strips only inside a session without Special Allowance", () => {
    const grants = [
      {
        id: "g1",
        role: "dsl",
        permission: null,
        scopePath: "elite",
        conditions: [],
        startsAt: null,
        expiresAt: null,
      },
    ];
    const plain = resolvePermissions(toIamGrants({ userID: "usr_m", grants }), null);
    const stripped = resolvePermissions(
      toIamGrants({ userID: "usr_m", grants, actingFor: acting(false) }),
      null,
    );
    const special = resolvePermissions(
      toIamGrants({ userID: "usr_m", grants, actingFor: acting(true) }),
      null,
    );
    expect(plain.has("safeguarding.cases.read" as never)).toBe(true);
    expect(stripped.has("safeguarding.cases.read" as never)).toBe(false);
    expect(stripped.has("messages.oversee" as never)).toBe(false);
    expect(special.has("safeguarding.cases.read" as never)).toBe(true);
  });
});

describe("Impersonation Middleware decision", () => {
  it("passes ordinary members, hides tenant endpoints from operators outside a session", () => {
    expect(guardDecision({ operator: false, actingFor: null, tags: [] })).toEqual({ kind: "pass" });
    expect(guardDecision({ operator: true, actingFor: null, tags: [] })).toEqual({
      kind: "not_found",
    });
  });

  it("lets an operator outside a session reach only an operator-system endpoint", () => {
    expect(guardDecision({ operator: true, actingFor: null, tags: [OPERATOR_SYSTEM_TAG] })).toEqual(
      { kind: "pass" },
    );
    expect(guardDecision({ operator: true, actingFor: null, tags: [FINANCIAL_TAG] })).toEqual({
      kind: "not_found",
    });
    // Inside a session the tag changes nothing: the call is still recorded.
    expect(
      guardDecision({ operator: false, actingFor: acting(false), tags: [OPERATOR_SYSTEM_TAG] }),
    ).toEqual({ kind: "record" });
  });

  it("records every call in a session and refuses financial ones", () => {
    expect(guardDecision({ operator: false, actingFor: acting(false), tags: [] })).toEqual({
      kind: "record",
    });
    expect(
      guardDecision({ operator: false, actingFor: acting(true), tags: [FINANCIAL_TAG] }),
    ).toEqual({ kind: "financial" });
  });
});

describe("Operator second factor (criterion 5.3, every operator surface)", () => {
  it("needs the Operator Flag, no session and a recorded factor; fails closed", () => {
    for (const f of ["totp", "backup_code", "passkey"] as const)
      expect(operatorFactorSatisfied({ operator: true, secondFactor: f })).toBe(true);
    expect(operatorFactorSatisfied({ operator: true, secondFactor: null })).toBe(false);
    expect(operatorFactorSatisfied({ operator: true })).toBe(false);
    expect(operatorFactorSatisfied({ operator: false, secondFactor: "totp" })).toBe(false);
    expect(
      operatorFactorSatisfied({ operator: true, secondFactor: "totp", actingFor: acting(true) }),
    ).toBe(false);
  });
});

describe("Operator enrolment floor (ACA-2764)", () => {
  const session = (state: string): Parameters<typeof operatorFactorSatisfied>[0] => ({
    operator: true,
    secondFactor: "passkey",
    operatorSession: {
      state,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      idleMinutes: 30,
    },
  });

  it("an unfinished enrolment withholds operator authority even with a proved factor", () => {
    expect(operatorSessionBlock(session("enrol"))).toBe("enrol");
    expect(operatorFactorSatisfied(session("enrol"))).toBe(false);
  });

  it("only an active session is open; idle, expired and unknown states stay closed", () => {
    expect(operatorSessionBlock(session("active"))).toBeNull();
    expect(operatorFactorSatisfied(session("active"))).toBe(true);
    expect(operatorSessionBlock(session("idle"))).toBe("idle");
    expect(operatorSessionBlock(session("expired"))).toBe("expired");
    expect(operatorSessionBlock(session("enrolled-ish"))).toBe("expired");
    expect(operatorFactorSatisfied(session("enrolled-ish"))).toBe(false);
  });
});
