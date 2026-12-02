import { describe, expect, it } from "vitest";

import { KIND_CHANNELS, TEXT_POLICY } from "../notification-policy";
import {
  STAFF_PUSH_COPY,
  deepLinkFor,
  isLockedCell,
  isMandatory,
  isUrgent,
  notificationPersona,
  staffIntents,
  type StaffNotificationKind,
} from "../notifications";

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
      "member_recovery_requested",
      "message_reported",
      "registration_submitted",
      "showcase_render_failed",
      "showcase_render_ready",
      "showcase_taken_down",
      "staff_photo_approved",
      "staff_photo_rejected",
      "staff_photo_waiting",
      "video_analysis_failed",
      "video_analysis_ready",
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

  it("keeps the staff persona for the other staff kinds", () => {
    expect(notificationPersona("staff", "clearance_due")).toBe("staff");
    expect(notificationPersona("staff")).toBe("staff");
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

  it("analysis ready is in-app only, analysis failed in-app + push, neither ever text, copy free of payload values", () => {
    for (const kind of ["video_analysis_ready", "video_analysis_failed"] as const) {
      const key = `staff.${kind}` as const;
      expect(KIND_CHANNELS[key]).toEqual(
        kind === "video_analysis_ready" ? ["in_app"] : ["in_app", "push"],
      );
      expect(TEXT_POLICY[key]).toEqual({ sms: "never", whatsapp: "never" });
      const intent = staffIntents({
        kind,
        recordId: "vm_Layla",
        data: { matchId: "vm_Layla", fixtureId: "fix_Tigers" },
        recipientUserIds: ["usr_a"],
        at: "2026-10-17T08:00:00Z",
      })[0]!;
      expect(`${intent.title} ${intent.body}`).not.toMatch(/Layla|Tigers|vm_|fix_|error/i);
      // A coach with no staff persona must still be able to open the link.
      expect(notificationPersona("staff", kind)).toBeNull();
      expect(deepLinkFor(intent)).toEqual({
        mobile: "/match/fix_Tigers/video-results",
        console: "/competition/video/fix_Tigers",
      });
    }
  });
});
