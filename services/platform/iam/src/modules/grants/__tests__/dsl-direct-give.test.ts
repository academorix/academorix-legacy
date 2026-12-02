/**
 * @file dsl-direct-give.test.ts
 * @description Unit tests for what a direct `dsl` grant answers first (r10, ACA-2885 w1; CTO
 * Ops-confirm ruling, the stricter order): no escalation (`unheldConferred`, `iam_you_cannot_give`)
 * before the round-trip and 90-day checks in iam's `createGrant`.
 *
 *   an owner never holds the case read, so an owner's direct `dsl` grant is refused by no escalation
 *   (no confirmation request is written for it) · a lead holds it, so their direct grant goes on to
 *   the 90-day step · the first permission not held, in order · nothing conferred, nothing refused
 *
 * The owner's path to a lead is a request (the nominee's acceptance asks for the confirmation), as
 * dsl-ops-confirm.test.ts drives it end to end.
 *
 * Purpose: pin the order decision without a database (the Encore suites are dsl-hardening.test.ts
 * and dsl-ops-confirm.test.ts).
 * Boundary: imports the pure rule file and the iam package only; never a service, client, database
 * or the Encore runtime.
 * Runtime: vitest.
 * Governing contract: Linear ACA-2885 (B1, s2, r10 w1).
 */
import { academorixIam, roleCan, type AcademorixPermission } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import {
  DSL_ROLE,
  NAME_LEAD_NEXT_STEP,
  unheldConferred,
  unheldGiveRefusal,
} from "../actions/dsl-nominations-rules";

const CASE_READ: AcademorixPermission = "safeguarding.cases.read";

/** What a role holds unconditionally, as `can` reads a grant of it at the academy root. */
const holdsAs = (role: string) => (p: AcademorixPermission) => roleCan(role, p);

describe("a direct dsl grant: no escalation answers before the 90-day step (r10)", () => {
  it("only the dsl role holds the case read; an owner and an admin never do", () => {
    expect(academorixIam.rolesWith(CASE_READ)).toEqual([DSL_ROLE]);
    expect(roleCan("owner", CASE_READ)).toBe(false);
    expect(roleCan("admin", CASE_READ)).toBe(false);
  });

  it("an owner's direct dsl grant is refused by no escalation, naming the case read", () => {
    expect(unheldConferred([CASE_READ], holdsAs("owner"))).toBe(CASE_READ);
    expect(unheldConferred([CASE_READ], holdsAs("admin"))).toBe(CASE_READ);
  });

  it("a lead holds it, so their direct grant goes on to the round-trip and 90-day checks", () => {
    expect(unheldConferred([CASE_READ], holdsAs(DSL_ROLE))).toBeNull();
  });

  it("answers the first permission not held, in the order conferred", () => {
    const held = new Set(["b"]);
    expect(unheldConferred(["b", "a", "c"], (p) => held.has(p))).toBe("a");
    expect(unheldConferred(["b"], (p) => held.has(p))).toBeNull();
  });

  it("a grant conferring no restricted permission is never refused here", () => {
    expect(unheldConferred([], () => false)).toBeNull();
  });
});

describe("an owner giving the lead role directly is pointed to Name the safeguarding lead (ACA-2926)", () => {
  it("keys on the permission only the dsl role confers, not on the role name given", () => {
    const unheld = unheldConferred([CASE_READ], holdsAs("owner"));
    expect(unheld).toBe(CASE_READ);
    const refusal = unheldGiveRefusal(unheld!, academorixIam.rolesWith(CASE_READ));
    expect(refusal.nextStep).toBe(NAME_LEAD_NEXT_STEP);
    expect(refusal.message).toContain("Name the safeguarding lead");
  });

  it("an admin is pointed the same way (the refusal is about the permission, not the rank)", () => {
    const unheld = unheldConferred([CASE_READ], holdsAs("admin"));
    expect(unheldGiveRefusal(unheld!, academorixIam.rolesWith(CASE_READ)).nextStep).toBe(
      NAME_LEAD_NEXT_STEP,
    );
  });

  it("a permission other roles also confer keeps the plain refusal and no pointer", () => {
    const refusal = unheldGiveRefusal("athletes.create", ["admin", "owner"]);
    expect(refusal).toEqual({ message: "you can't give athletes.create", nextStep: null });
    expect(unheldGiveRefusal("x", [])).toEqual({ message: "you can't give x", nextStep: null });
  });

  it("the decision is unchanged: only a refusal (iam_you_cannot_give) is answered, a lead is not", () => {
    // `unheldConferred` still decides; the helper only words it, so a holder is never refused here.
    expect(unheldConferred([CASE_READ], holdsAs(DSL_ROLE))).toBeNull();
  });
});
