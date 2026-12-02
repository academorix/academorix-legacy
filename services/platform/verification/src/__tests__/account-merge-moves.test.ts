import { describe, expect, it } from "vitest";

import { moveStatements } from "../../../service-kit/account-merge";
import { VERIFICATION_MERGE_MOVES } from "../modules/verification/functions/account-merge-moves";

/*
 * ACA-3034: verification's account-merge move list. The tables and columns are checked against the
 * migrations by service-kit/__tests__/account-merge-coverage.test.ts; here, that every move builds
 * its statements and that the append-only history is never touched.
 */
describe("verification account-merge moves", () => {
  it("builds the statements of every move (no plain-identifier refusal)", () => {
    for (const spec of VERIFICATION_MERGE_MOVES) expect(() => moveStatements(spec)).not.toThrow();
  });

  it("moves the person's cases, consents, party place and sent requirement documents", () => {
    expect(VERIFICATION_MERGE_MOVES.map((s) => `${s.table}.${s.column}`).sort()).toEqual([
      "requirements.sent_by",
      "verification_cases.subject_user_id",
      "verification_consents.subject_user_id",
      "verification_parties.subject_user_id",
    ]);
  });

  it("never updates an append-only table (a trigger would refuse it)", () => {
    const tables = new Set(VERIFICATION_MERGE_MOVES.map((s) => s.table));
    expect(tables.has("verification_reviews")).toBe(false);
    expect(tables.has("requirement_decisions")).toBe(false);
  });

  it("drops B's party row only where A holds the same role in the same case", () => {
    const party = VERIFICATION_MERGE_MOVES.find((s) => s.table === "verification_parties");
    expect(party?.unique).toEqual(["case_id", "role"]);
    const { drop } = moveStatements(party!);
    expect(drop).toContain("DELETE FROM verification_parties");
    expect(drop).toContain("a.tenant_id = b.tenant_id");
  });
});
