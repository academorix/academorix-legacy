import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  MEMBER_ERASURE_RULES,
  holdsUserId,
  userIdColumns,
} from "../modules/support/functions/member-erasure-rules.function";

/*
 * ACA-3116: every support column that holds a person's user id has an account-erasure rule
 * (member-erasure-rules.function.ts). A new table or column with a user id and no rule fails
 * here, so an erased member's data cannot stay in support by accident. Pure: plain vitest.
 */
const MIGRATIONS = fileURLToPath(new URL("../database/migrations", import.meta.url));

function migrations(): string[] {
  return readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".up.sql"))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
    .map((f) => readFileSync(join(MIGRATIONS, f), "utf8"));
}

describe("support: an account-erasure rule for every user id (ACA-3116)", () => {
  const found = userIdColumns(migrations());

  it("finds the user id columns (the reader still works)", () => {
    expect(found).toContain("support_tickets.user_id");
    expect(found).toContain("support_ticket_messages.author_user_id");
    expect(found).toContain("support_file_requests.sent_by");
    expect(found).toContain("app_requests.user_id");
  });

  it("every column that holds a user id has a rule", () => {
    const missing = found.filter((c) => !(c in MEMBER_ERASURE_RULES));
    expect(missing).toEqual([]);
  });

  it("every rule names a column that exists (no stale rule)", () => {
    const stale = Object.keys(MEMBER_ERASURE_RULES).filter((c) => !found.includes(c));
    expect(stale).toEqual([]);
  });

  it("the member's free text is never kept: tickets, messages and file requests", () => {
    expect(MEMBER_ERASURE_RULES["support_tickets.user_id"]?.kind).toBe("deleted");
    expect(MEMBER_ERASURE_RULES["support_ticket_messages.author_user_id"]?.kind).toBe("cleared");
    expect(MEMBER_ERASURE_RULES["support_file_requests.sent_by"]?.kind).toBe("cleared");
    expect(MEMBER_ERASURE_RULES["app_requests.user_id"]?.kind).toBe("deleted");
  });

  it("reads columns from CREATE TABLE and from ALTER TABLE … ADD COLUMN", () => {
    const sql = [
      `CREATE TABLE a (\n  id uuid PRIMARY KEY,\n  owner_user_id uuid NOT NULL,\n  note text NOT NULL -- usr_ in prose\n);`,
      `ALTER TABLE a ADD COLUMN closed_by uuid NULL;\nALTER TABLE b\n  ADD COLUMN x text NULL,\n  ADD COLUMN reviewer text NULL; -- the operator (usr_…)`,
    ];
    expect(userIdColumns(sql).sort()).toEqual(
      ["a.closed_by", "a.note", "a.owner_user_id", "b.reviewer"].sort(),
    );
    expect(holdsUserId("tenant_id", "")).toBe(false);
    expect(holdsUserId("by_user", "")).toBe(true);
  });
});
