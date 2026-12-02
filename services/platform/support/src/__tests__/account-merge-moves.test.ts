import { describe, expect, it } from "vitest";

import { moveStatements } from "../../../service-kit/account-merge";
import {
  SUPPORT_GLOBAL_MOVES,
  SUPPORT_MERGE_MOVES,
} from "../modules/support/functions/account-merge-moves";

/*
 * ACA-3034: support's account-merge move list. The tables and columns are checked against the
 * migrations by service-kit/__tests__/account-merge-coverage.test.ts; here, that every move builds
 * its statements and that the history stays where it is.
 */
describe("support account-merge moves", () => {
  const all = [...SUPPORT_MERGE_MOVES, ...SUPPORT_GLOBAL_MOVES];

  it("builds the statements of every move (no plain-identifier refusal)", () => {
    for (const spec of all) expect(() => moveStatements(spec)).not.toThrow();
  });

  it("moves the member's tickets, grants, sent files, app requests and account grants", () => {
    expect(all.map((s) => `${s.table}.${s.column}`).sort()).toEqual([
      "account_grants.grantor_user_id",
      "app_requests.user_id",
      "support_file_requests.sent_by",
      "support_grants.grantor_user_id",
      "support_grants.impersonated_user_id",
      "support_tickets.user_id",
    ]);
  });

  it("leaves acts and operators' own records on the merged account", () => {
    const tables = new Set(all.map((s) => s.table));
    for (const kept of [
      "support_ticket_messages",
      "impersonation_sessions",
      "impersonation_requests",
      "operator_roster",
      "operator_tenant_log",
    ])
      expect(tables.has(kept)).toBe(false);
  });

  it("marks only the account-scope grants as global (every other table is tenant-owned)", () => {
    expect(SUPPORT_GLOBAL_MOVES.every((s) => s.global === true)).toBe(true);
    expect(SUPPORT_MERGE_MOVES.some((s) => s.global)).toBe(false);
  });
});
