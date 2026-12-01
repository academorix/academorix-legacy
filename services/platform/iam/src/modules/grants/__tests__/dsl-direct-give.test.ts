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

import { DSL_ROLE, unheldConferred } from "../actions/dsl-nominations-rules";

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
