import { LEGAL_VERSION } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  LEGAL_AI_ROUTES,
  fullLegalVersion,
  legalVersionRouteProblem,
  liveLegalVersion,
  type ApprovedRoute,
} from "../functions/bedrock-route-gate.function";

/*
 * The legal switch order (CTO ruling 28 Nov, ACA-2623 switch-on step): LEGAL_VERSION
 * (packages/academorix/domain/src/core/platform/requirements.ts) must always name a version that has a
 * LEGAL_AI_ROUTES row (bedrock-route-gate.ts). Moving LEGAL_VERSION without adding the approved
 * provider/region row in the same commit fails this plain test, so box-green stops the wrong order
 * before production, where every AI call would otherwise fail closed.
 */

type RouteTable = Readonly<Record<string, readonly ApprovedRoute[]>>;

/**
 * The switch-order assertion, run on the real value and on the must-fail fixture alike. Its
 * failure message is the whole problem sentence (vitest would shorten a compared string).
 */
function expectRowForLegalVersion(
  legalVersion: string | null | undefined,
  table: RouteTable = LEGAL_AI_ROUTES,
): void {
  const problem = legalVersionRouteProblem(legalVersion, table);
  expect(problem === null, problem ?? "").toBe(true);
}

describe("LEGAL_VERSION has a LEGAL_AI_ROUTES row", () => {
  it("passes for the legal version in force (the source liveLegalVersion() reads)", () => {
    expect(fullLegalVersion(LEGAL_VERSION)).toBe(liveLegalVersion());
    expectRowForLegalVersion(LEGAL_VERSION);
    expect(legalVersionRouteProblem()).toBeNull();
  });

  it("fails for a version with no row (must-fail fixture: 1.0.6), naming the switch-on step", () => {
    const step =
      "add the approved provider/region row for 1.0.6 to LEGAL_AI_ROUTES in the same commit that moves LEGAL_VERSION (ACA-2623 switch-on step)";
    expect(() => expectRowForLegalVersion("1.0.6")).toThrow(step);
    expect(legalVersionRouteProblem("1.0.6")).toBe(
      `LEGAL_VERSION 1.0.6 has no LEGAL_AI_ROUTES row: ${step}`,
    );
  });

  it("compares in full: 1.0 is 1.0.0, and 1.0.6 passes once its own row exists", () => {
    expectRowForLegalVersion("1.0");
    expectRowForLegalVersion("1.0.0");
    expectRowForLegalVersion("1.0.1");
    expectRowForLegalVersion("1.0.2");
    expectRowForLegalVersion("1.0.3");
    expectRowForLegalVersion("1.0.4");
    expectRowForLegalVersion("1.0.5");
    const withRow: RouteTable = {
      ...LEGAL_AI_ROUTES,
      "1.0.6": [{ provider: "anthropic", location: "us", place: "the United States" }],
    };
    expectRowForLegalVersion("1.0.6", withRow);
    expect(() => expectRowForLegalVersion("1.1", withRow)).toThrow(
      "add the approved provider/region row for 1.1.0 to LEGAL_AI_ROUTES",
    );
  });

  it("fails for a blank or malformed version too (undefined means LEGAL_VERSION)", () => {
    for (const bad of ["", "  ", "v1.0", "1.0.0.1", null])
      expect(() => expectRowForLegalVersion(bad), String(bad)).toThrow(
        "to LEGAL_AI_ROUTES in the same commit that moves LEGAL_VERSION (ACA-2623 switch-on step)",
      );
  });
});
