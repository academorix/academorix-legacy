import { emergencyAlertIntents, pickupCompletedIntents } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  at,
  athleteId,
  GOAL_LEAK,
  goalNotices,
  guardians,
  LEAK,
  namedNotices,
  OTHER_GUARDIAN,
  SCORER_GUARDIAN,
  SCORER_SELF,
  STAFF_MEMBER,
} from "./push-privacy-samples";
import { kindOnlyPush, pushNotice } from "./text-copy";

/*
 * Spec 050 Requirement 15.2: a push names no child and carries no special-category fact. Every
 * producer of a safeguarding, attendance, document or progress notice (`push-privacy-samples.ts`)
 * is run with a named child, a named collector and a document label, and its push words
 * (`pushNotice`, what `channelText` sends for push) carry none of them, in every language.
 */

describe("push words for safeguarding, attendance, documents and progress", () => {
  const notices = namedNotices();

  it("covers every producer it means to (each one names someone in its own text)", () => {
    expect(notices.length).toBeGreaterThanOrEqual(20);
    expect(notices.some((n) => LEAK.test(`${n.title} ${n.body}`))).toBe(true);
  });

  it("every one of them sends kind-only push words", () => {
    for (const n of notices) expect(kindOnlyPush(n), `${n.category}.${n.kind}`).toBe(true);
  });

  it("no child, collector, document or time reaches the push, in any language", () => {
    for (const locale of ["en", "ar", "ru", "fr", null])
      for (const n of notices) {
        const push = pushNotice(n, locale);
        expect(push.title, `${n.category}.${n.kind} ${locale}`).not.toMatch(LEAK);
        expect(push.body, `${n.category}.${n.kind} ${locale}`).not.toMatch(LEAK);
        expect(push.title.length).toBeGreaterThan(0);
        expect(push.body.length).toBeGreaterThan(0);
      }
  });

  it("speaks the recipient's language, English for any other", () => {
    const [pickup] = pickupCompletedIntents({
      athleteId,
      athleteFirstName: "Layla",
      eventId: null,
      pickedUpBy: "Sara Mansoori",
      guardianUserIds: guardians,
      at,
      pickupEventId: "pk_3",
    });
    if (!pickup) throw new Error("no pickup notice");
    expect(pushNotice(pickup, "en")).toEqual({
      title: "Pickup recorded",
      body: "A pickup was recorded. Open the app for details.",
    });
    expect(pushNotice(pickup, "ar").title).toBe("تم تسجيل الاستلام");
    expect(pushNotice(pickup, "ru").title).toBe("Забор ребёнка записан");
    expect(pushNotice(pickup, "de")).toEqual(pushNotice(pickup, "en"));
  });

  it("an emergency alert keeps the academy's broadcast words (they name no child)", () => {
    const [alert] = emergencyAlertIntents({
      broadcastId: "bc_1",
      title: "Lightning",
      message: "Everyone off the pitches now.",
      recipientUserIds: guardians,
      at,
    });
    if (!alert) throw new Error("no alert");
    expect(kindOnlyPush(alert)).toBe(false);
  });

  it("other categories keep their own push words", () => {
    const others: { category: string; kind: string }[] = [
      { category: "schedule", kind: "session_changed" },
      { category: "messages", kind: "message" },
      { category: "announcements", kind: "announcement" },
      { category: "payments", kind: "payment_due" },
      { category: "staff", kind: "incident_reported_staff" },
    ];
    for (const n of others) expect(kindOnlyPush(n), `${n.category}.${n.kind}`).toBe(false);
  });
});

/*
 * Owner decision (28 Nov): a goal push names the scorer only to the scorer's own guardians and the
 * scorer themself; another family's guardian and staff get kind-only words. The words per
 * recipient are what `channelText` sends for push: kind-only (`pushNotice`) when `kindOnlyPush`,
 * else the notice's own title and body.
 */
describe("goal push words by recipient", () => {
  const pushFor = (userId: string, locale: string | null) => {
    const mine = goalNotices().filter((n) => n.recipientUserId === userId);
    expect(mine, userId).toHaveLength(1);
    return mine.map((n) => ({
      kind: n.kind,
      ...(kindOnlyPush(n) ? pushNotice(n, locale) : { title: n.title, body: n.body }),
    }));
  };

  it("the scorer's own guardian and the scorer themself: the child's first name", () => {
    for (const own of [SCORER_GUARDIAN, SCORER_SELF])
      expect(pushFor(own, "en"), own).toEqual([
        { kind: "match_goal_own_child", title: "Goal! Layla scored", body: "U10 Lions 2–1 · 34'" },
      ]);
  });

  it("another family's guardian and staff: kind-only words, in every language", () => {
    for (const other of [OTHER_GUARDIAN, STAFF_MEMBER]) {
      expect(pushFor(other, "en"), other).toEqual([
        {
          kind: "match_goal",
          title: "Goal scored",
          body: "A goal was scored in your team's match. Open the app for the score.",
        },
      ]);
      for (const locale of ["ar", "ru", "fr", null])
        for (const push of pushFor(other, locale)) {
          expect(push.title, `${other} ${locale}`).not.toMatch(GOAL_LEAK);
          expect(push.body, `${other} ${locale}`).not.toMatch(GOAL_LEAK);
        }
    }
  });

  it("the named kind keeps its words; the team-family kind is kind-only", () => {
    expect(kindOnlyPush({ category: "schedule", kind: "match_goal_own_child" })).toBe(false);
    expect(kindOnlyPush({ category: "schedule", kind: "match_goal" })).toBe(true);
  });
});
