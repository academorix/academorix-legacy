/**
 * @file no-lead-coverage.test.ts
 * @description The daily no-lead reminder's per-case rule (ACA-3088 s4, CTO ruling 2 Dec), pure:
 *
 *   only branch leads + an open ROOT case: uncovered (the reminder and the Ops alert go) · a branch
 *   case covered by its own branch lead: covered · a branch case with no branch lead but a root
 *   lead: covered · a branch case whose branch has no lead and no root lead: uncovered · another
 *   branch's lead never covers it · a lead outside its window covers nothing · owner and admin grants
 *   never cover a case · an empty rota leaves every case uncovered · a count only.
 *
 * Purpose: pin the coverage rule `openCasesWithoutLead` applies (`uncoveredCases`).
 * Boundary: test-only; made-up ids, no I/O.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3088.
 */
import type { SafeguardingLeadGrant, SafeguardingScopeNode } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { uncoveredCases } from "../functions/case-routing.function";

const ROOT = "t_root";
const NORTH = `${ROOT}.north`;
const SOUTH = `${ROOT}.south`;
const NOW = new Date("2026-12-02T07:00:00.000Z");
const HOUR = 3_600_000;

const dsl = (
  scopePath: string,
  more: Partial<SafeguardingLeadGrant> = {},
): SafeguardingLeadGrant => ({
  role: "dsl",
  scopePath,
  conditions: [],
  startsAt: null,
  expiresAt: null,
  ...more,
});
let n = 0;
const openCase = (scopePath: string): SafeguardingScopeNode => ({
  scopePath,
  object: { type: "case", id: `sgc_${++n}`, ownerIds: [] },
});

const rota = (...members: [string, SafeguardingLeadGrant[]][]) => new Map(members);

describe("uncoveredCases (ACA-3088 s4: the daily no-lead reminder, per open case)", () => {
  it("only branch leads on the rota and an open ROOT case: uncovered", () => {
    const branchOnly = rota(["usr_north", [dsl(NORTH)]], ["usr_south", [dsl(SOUTH)]]);
    expect(uncoveredCases(branchOnly, [openCase(ROOT)], NOW)).toBe(1);
  });

  it("a branch case covered by its own branch lead: covered", () => {
    const branchOnly = rota(["usr_north", [dsl(NORTH)]]);
    expect(uncoveredCases(branchOnly, [openCase(`${NORTH}.u12`)], NOW)).toBe(0);
  });

  it("a branch case with no branch lead but a root lead: covered", () => {
    const rootOnly = rota(["usr_root", [dsl(ROOT)]]);
    expect(uncoveredCases(rootOnly, [openCase(`${NORTH}.u12`), openCase(ROOT)], NOW)).toBe(0);
  });

  it("an uncovered branch case (its branch has no lead, no root lead): uncovered", () => {
    const northOnly = rota(["usr_north", [dsl(NORTH)]]);
    expect(
      uncoveredCases(northOnly, [openCase(`${SOUTH}.u9`), openCase(`${NORTH}.u12`)], NOW),
    ).toBe(1);
  });

  it("counts every uncovered case, root and branch alike", () => {
    const northOnly = rota(["usr_north", [dsl(NORTH)]]);
    const open = [openCase(ROOT), openCase(`${SOUTH}.u9`), openCase(`${NORTH}.u10`)];
    expect(uncoveredCases(northOnly, open, NOW)).toBe(2);
  });

  it("a lead outside their grant's window covers nothing; inside it does", () => {
    const windowed = rota([
      "usr_north",
      [
        dsl(NORTH, {
          startsAt: new Date(NOW.getTime() - HOUR),
          expiresAt: new Date(NOW.getTime() + HOUR),
        }),
      ],
    ]);
    const open = [openCase(`${NORTH}.u12`)];
    expect(uncoveredCases(windowed, open, NOW)).toBe(0);
    expect(uncoveredCases(windowed, open, new Date(NOW.getTime() + 2 * HOUR))).toBe(1);
  });

  it("owner and admin grants never cover a case", () => {
    const managers = rota(
      ["usr_owner", [{ ...dsl(ROOT), role: "owner" }]],
      ["usr_admin", [{ ...dsl(ROOT), role: "admin" }]],
    );
    expect(uncoveredCases(managers, [openCase(ROOT), openCase(`${NORTH}.u12`)], NOW)).toBe(2);
  });

  it("an empty rota leaves every open case uncovered; no open case, nothing to say", () => {
    expect(uncoveredCases(new Map(), [openCase(ROOT), openCase(`${NORTH}.u12`)], NOW)).toBe(2);
    expect(uncoveredCases(rota(["usr_north", [dsl(NORTH)]]), [], NOW)).toBe(0);
  });
});
