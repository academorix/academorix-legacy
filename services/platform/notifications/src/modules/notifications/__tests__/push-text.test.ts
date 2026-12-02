import {
  emergencyAlertIntents,
  pickupCompletedIntents,
  type NotificationIntent,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  at,
  athleteId,
  NAME_LEAK,
  goalNotices,
  guardians,
  LEAK,
  namedNotices,
  OTHER_GUARDIAN,
  SCORER_GUARDIAN,
  SCORER_SELF,
  STAFF_MEMBER,
} from "../actions/push-privacy-samples";
import { kindOnlyPush, pushNotice } from "../functions/text-copy.function";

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
 * ACA-368 (CTO ruling, 28 Nov): a goal push names the scorer only to the scorer's own guardians and
 * the scorer themself; another family's guardian and staff get the team-family goal, "Goal! <team>
 * <score>", with no child's name or athlete id. The words per recipient are what `channelText`
 * sends for push: kind-only (`pushNotice`) when `kindOnlyPush`, else the notice's own title and body.
 */
describe("goal push words by recipient", () => {
  const LOCALES = ["en", "ar", "ru", "fr", null];
  const OWN = [SCORER_GUARDIAN, SCORER_SELF];
  const OTHERS = [OTHER_GUARDIAN, STAFF_MEMBER];
  const SIDES: ("ours" | "theirs")[] = ["ours", "theirs"];

  const pushFor = (userId: string, locale: string | null, side: "ours" | "theirs" = "ours") => {
    const mine = goalNotices(side).filter((n) => n.recipientUserId === userId);
    expect(mine, userId).toHaveLength(1);
    return mine.map((n) => ({
      kind: n.kind,
      ...(kindOnlyPush(n) ? pushNotice(n, locale) : { title: n.title, body: n.body }),
    }));
  };

  it("the scorer's own guardian and the scorer themself: the child's first name", () => {
    for (const own of OWN)
      expect(pushFor(own, "en"), own).toEqual([
        { kind: "match_goal_own_child", title: "Goal! Layla scored", body: "U10 Lions 2–1 · 34'" },
      ]);
  });

  it("another family's guardian and staff: team and score, never the child, in any language", () => {
    for (const other of OTHERS)
      for (const locale of LOCALES) {
        const push = pushFor(other, locale);
        expect(push, `${other} ${locale}`).toEqual([
          { kind: "match_goal", title: "Goal! U10 Lions 2–1", body: "34'" },
        ]);
        for (const p of push) {
          expect(p.title, `${other} ${locale}`).not.toMatch(NAME_LEAK);
          expect(p.body, `${other} ${locale}`).not.toMatch(NAME_LEAK);
        }
      }
  });

  it("the other team's goal: team and score for everyone, nobody named", () => {
    for (const userId of [...OWN, ...OTHERS])
      for (const locale of LOCALES)
        expect(pushFor(userId, locale, "theirs"), `${userId} ${locale}`).toEqual([
          { kind: "match_goal", title: "U10 Lions 2–1", body: "The other team scored · 34'" },
        ]);
  });

  it("no child's name or athlete id for anyone but the scorer's guardians and the scorer", () => {
    const all = SIDES.flatMap((side) => goalNotices(side).map((n) => ({ side, n })));
    const words = (n: NotificationIntent) =>
      `${n.title} ${n.body} ${JSON.stringify(n.data)} ${n.athleteId ?? ""}`;
    const named = all.filter((x) => x.side === "ours" && OWN.includes(x.n.recipientUserId));
    // The scorer's own guardian and the scorer: the named kind, with the name and athlete id.
    expect(named.map((x) => [x.n.recipientUserId, x.n.kind])).toEqual(
      OWN.map((userId) => [userId, "match_goal_own_child"]),
    );
    for (const x of named) expect(words(x.n)).toMatch(NAME_LEAK);
    // Everyone else, for our goal and theirs: the team-family kind, no name, no athlete id.
    const rest = all.filter((x) => !named.includes(x));
    expect(rest).toHaveLength(OTHERS.length + OWN.length + OTHERS.length);
    for (const x of rest) {
      expect(x.n.kind, x.n.recipientUserId).toBe("match_goal");
      expect(words(x.n), x.n.recipientUserId).not.toMatch(NAME_LEAK);
      expect(x.n.athleteId ?? null, x.n.recipientUserId).toBeNull();
    }
  });

  it("both goal kinds keep their own push words (neither is kind-only)", () => {
    expect(kindOnlyPush({ category: "schedule", kind: "match_goal_own_child" })).toBe(false);
    expect(kindOnlyPush({ category: "schedule", kind: "match_goal" })).toBe(false);
  });
});
