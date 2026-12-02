/**
 * @file readmissions-rule.test.ts
 * @description The pure rules of the safeguarding lead's readmission view (ACA-2769 k2 ADDITIONS
 * (2), readmissions-rule.ts): exactly the two readmission actions, ids + category + day only, and
 * gated on the DSL rota's keys, never `audit.view`.
 * Runtime: plain Vitest (no Encore, no database).
 */
import { academorixIam, roleCan } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { SAFEGUARDING_CONFIRM_PERMISSIONS } from "../../../../../../academorix/people/src/modules/athletes/actions/guardian-return-rule";
import {
  READMISSION_ACTIONS,
  READMISSION_VIEW_PERMISSIONS,
  isReadmissionAction,
  readmissionCategoryOf,
  readmissionItem,
  type ReadmissionEventFacts,
} from "../actions/readmissions-rule";

const event = (over: Partial<ReadmissionEventFacts> = {}): ReadmissionEventFacts => ({
  id: "aev_1",
  action: "family_invite.readmission_confirmed",
  actor: { userId: "usr_staff" },
  target: { type: "family_invite", id: "fin_1" },
  changes: [
    { field: "status", after: "sent" },
    { field: "category", after: "removed" },
  ],
  occurredAt: "2026-12-01T09:31:12.000Z",
  ...over,
});

describe("which events the view shows", () => {
  it("exactly the confirmed and the declined return", () => {
    expect([...READMISSION_ACTIONS]).toEqual([
      "family_invite.readmission_confirmed",
      "family_invite.readmission_declined",
    ]);
    for (const other of [
      "family_invite.revoked",
      "family_invite.awaiting_readmission",
      "family_invite.declined",
      "safeguarding_case.raised",
      "record.viewed",
      "family_invite.readmission_confirmed.x",
    ]) {
      expect(isReadmissionAction(other)).toBe(false);
      expect(readmissionItem(event({ action: other }))).toBeNull();
    }
  });

  it("never a readmission action on another kind of record", () => {
    expect(readmissionItem(event({ target: { type: "athlete", id: "ath_1" } }))).toBeNull();
  });
});

describe("the shape of an item: ids, category and day only", () => {
  it("a confirmed return", () => {
    expect(readmissionItem(event())).toEqual({
      id: "aev_1",
      outcome: "confirmed",
      inviteId: "fin_1",
      actorUserId: "usr_staff",
      category: "removed",
      on: "2026-12-01",
    });
  });

  it("a declined return", () => {
    const item = readmissionItem(
      event({
        action: "family_invite.readmission_declined",
        changes: [{ field: "category", after: "account_deleted" }],
      }),
    );
    expect(item).toMatchObject({ outcome: "declined", category: "account_deleted" });
  });

  it("carries no name, label, reason, scope or other field, whatever the event holds", () => {
    const rich = {
      ...event(),
      actor: { userId: "usr_staff", name: "Front Desk Fatima", role: "front_desk" },
      target: { type: "family_invite", id: "fin_1", label: "Mona Nasser" },
      reason: "a reason",
      scopePath: "acad.branch",
      changes: [
        { field: "category", after: "left" },
        { field: "note", after: "free text about the family" },
      ],
    };
    const item = readmissionItem(rich)!;
    expect(Object.keys(item).sort()).toEqual([
      "actorUserId",
      "category",
      "id",
      "inviteId",
      "on",
      "outcome",
    ]);
    expect(JSON.stringify(item)).not.toMatch(
      /Fatima|Mona|reason|free text|acad\.branch|front_desk/,
    );
  });

  it("a value that is not a category is never passed on", () => {
    expect(readmissionCategoryOf("removed for shouting")).toBeNull();
    expect(readmissionCategoryOf({ masked: true })).toBeNull();
    expect(readmissionCategoryOf(undefined)).toBeNull();
    expect(readmissionItem(event({ changes: [] }))!.category).toBeNull();
  });
});

describe("who may open it", () => {
  it("the DSL rota's keys, the same two that confirm a removed return", () => {
    expect([...READMISSION_VIEW_PERMISSIONS]).toEqual([...SAFEGUARDING_CONFIRM_PERMISSIONS]);
  });

  it("held by the dsl role only: never owner, admin or front desk alone, and never audit.view", () => {
    for (const key of READMISSION_VIEW_PERMISSIONS) {
      expect(academorixIam.rolesWith(key)).toEqual(["dsl"]);
      for (const role of ["owner", "admin", "front_desk", "branch_manager", "coach"] as const)
        expect(roleCan(role, key)).toBe(false);
    }
    expect(READMISSION_VIEW_PERMISSIONS as readonly string[]).not.toContain("audit.view");
    expect(roleCan("owner", "audit.view")).toBe(true);
  });
});
