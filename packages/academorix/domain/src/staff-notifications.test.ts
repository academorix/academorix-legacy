import { describe, expect, it } from "vitest";

import {
  STAFF_PUSH_COPY,
  isLockedCell,
  isMandatory,
  isUrgent,
  staffIntents,
  type StaffNotificationKind,
} from "./notifications";

/* Spec 054 Requirement 10 (B5): the staff category, its kinds and kind-only copy. */

const kinds = Object.keys(STAFF_PUSH_COPY) as StaffNotificationKind[];

describe("staff notifications", () => {
  it("has the five kinds from Requirement 10.1, plus the follow-ups of the gaps audit", () => {
    expect([...kinds].sort()).toEqual([
      "approval_decided",
      "approval_requested",
      "card_suggestion_proposed",
      "clearance_due",
      "expense_decided",
      "expense_paid",
      "expense_submitted",
      "incident_reported_staff",
      "message_reported",
      "registration_submitted",
      "website_profile_asked",
      "website_quote_answered",
    ]);
  });

  it("is mutable per channel except incident_reported_staff (10.4)", () => {
    expect(isLockedCell("staff", "push")).toBe(false);
    for (const kind of kinds)
      expect(isMandatory({ category: "staff", kind })).toBe(kind === "incident_reported_staff");
    expect(isUrgent({ category: "staff", kind: "incident_reported_staff" })).toBe(true);
    expect(isUrgent({ category: "staff", kind: "approval_requested" })).toBe(false);
  });

  it("builds one intent per recipient whose copy carries no payload value (10.3)", () => {
    const intents = staffIntents({
      kind: "clearance_due",
      recordId: "clr_1",
      data: { athleteId: "ath_Layla", clearanceId: "clr_1" },
      recipientUserIds: ["usr_a", "usr_b"],
      at: "2026-10-17T08:00:00Z",
    });
    expect(intents.map((i) => i.recipientUserId)).toEqual(["usr_a", "usr_b"]);
    expect(new Set(intents.map((i) => i.dedupeKey)).size).toBe(2);
    for (const i of intents) {
      expect(i).toMatchObject({ category: "staff", kind: "clearance_due" });
      expect(`${i.title} ${i.body}`).not.toMatch(/Layla|ath_|clr_/);
    }
  });
});
