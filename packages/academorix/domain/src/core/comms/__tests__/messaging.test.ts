import { describe, expect, it } from "vitest";

import { defaultPreference, shouldDeliver } from "../notifications";
import {
  broadcastRecipients,
  checkCanHide,
  checkCanPost,
  isRetained,
  mentionIntents,
  messageIntents,
  messageRetainUntil,
  planDirectThread,
  readReceipts,
  receiptSummary,
  reportConcernSummary,
  unreadIn,
  validateMessage,
  type Message,
  type MessageThread,
} from "#core/messaging/threads";

const coach = { userId: "usr_coach", kind: "staff" as const, name: "Omar Haddad" };
const minor = {
  userId: "usr_kid",
  kind: "athlete" as const,
  name: "Adam",
  age: 12,
  guardianUserIds: ["usr_sara", "usr_khalid"],
};
const adult = { userId: "usr_adult", kind: "athlete" as const, name: "Maya", age: 19 };
const sara = { userId: "usr_sara", kind: "guardian" as const, name: "Sara" };

describe("planDirectThread", () => {
  it("copies the first guardian when staff message a minor", () => {
    const p = planDirectThread(coach, [minor], { usr_sara: "Sara Al Mansoori" });
    expect(p.ok).toBe(true);
    expect(p.members.map((m) => m.userId)).toEqual(["usr_coach", "usr_kid", "usr_sara"]);
    expect(p.members.find((m) => m.userId === "usr_sara")?.addedBy).toBe("system");
    expect(p.involvesMinor).toBe(true);
    expect(p.notice).toContain("Sara Al Mansoori");
  });

  it("doesn't copy again when a guardian is already in", () => {
    const p = planDirectThread(coach, [minor, sara]);
    expect(p.members.filter((m) => m.addedBy === "system")).toHaveLength(0);
    expect(p.notice).toBeNull();
  });

  it("refuses a minor with no guardian on record", () => {
    const p = planDirectThread(coach, [{ ...minor, guardianUserIds: [] }]);
    expect(p.ok).toBe(false);
    expect(p.reason).toMatch(/no guardian/);
  });

  it("lets staff message an adult athlete 1:1", () => {
    const p = planDirectThread(coach, [adult]);
    expect(p.ok).toBe(true);
    expect(p.involvesMinor).toBe(false);
    expect(p.members).toHaveLength(2);
  });

  it("refuses family ↔ family threads", () => {
    const p = planDirectThread(sara, [{ userId: "usr_nadia", kind: "guardian", name: "Nadia" }]);
    expect(p.ok).toBe(false);
    expect(p.reason).toMatch(/staff/);
  });
});

describe("broadcasts", () => {
  it("go to guardians of minors and to adult athletes, never a minor directly", () => {
    const r = broadcastRecipients([
      { athleteUserId: "usr_kid", age: 12, guardianUserIds: ["usr_sara", "usr_khalid"] },
      { athleteUserId: null, age: 10, guardianUserIds: ["usr_sara"] },
      { athleteUserId: "usr_adult", age: 19, guardianUserIds: ["usr_mum"] },
    ]);
    expect(r).toEqual([
      { userId: "usr_sara", kind: "guardian" },
      { userId: "usr_khalid", kind: "guardian" },
      { userId: "usr_adult", kind: "athlete" },
    ]);
  });

  it("recipients can't reply-all; the sender can post again", () => {
    const t = {
      kind: "broadcast" as const,
      repliesAllowed: false,
      createdBy: "usr_coach" as const,
      members: [
        { userId: "usr_coach", kind: "staff", name: "", addedBy: "creator", minor: false },
        { userId: "usr_sara", kind: "guardian", name: "", addedBy: "creator", minor: false },
      ] as MessageThread["members"],
    };
    expect(checkCanPost(t, "usr_sara")).toMatch(/privately/);
    expect(checkCanPost(t, "usr_coach")).toBeNull();
    expect(checkCanPost(t, "usr_other")).toMatch(/not in/);
  });
});

describe("messages", () => {
  it("validates body and attachments", () => {
    expect(validateMessage("  ")).toMatch(/Write a message/);
    expect(validateMessage("x".repeat(4001))).toMatch(/under/);
    expect(
      validateMessage("", [{ name: "form.pdf", mime: "application/pdf", sizeBytes: 1000 }]),
    ).toBeNull();
    expect(
      validateMessage("hi", [{ name: "a.exe", mime: "application/x-msdownload", sizeBytes: 10 }]),
    ).toMatch(/PDF or an image/);
    expect(
      validateMessage("hi", [
        { name: "big.pdf", mime: "application/pdf", sizeBytes: 11 * 1024 * 1024 },
      ]),
    ).toMatch(/10 MB/);
  });

  it("staff can't delete; families hide from their own view", () => {
    expect(checkCanHide("staff")).toMatch(/can't delete/);
    expect(checkCanHide("guardian")).toBeNull();
  });

  it("keeps minor threads 7 years and adult threads 2", () => {
    expect(messageRetainUntil("2026-01-01T00:00:00.000Z", true)).toBe("2033-01-01T00:00:00.000Z");
    expect(messageRetainUntil("2026-01-01T00:00:00.000Z", false)).toBe("2028-01-01T00:00:00.000Z");
    expect(isRetained({ retainUntil: "2028-01-01T00:00:00.000Z" }, new Date("2029-01-01"))).toBe(
      false,
    );
  });

  it("counts unread and summarises receipts", () => {
    const t = {
      members: [
        { userId: "usr_coach", kind: "staff", name: "Omar", addedBy: "creator", minor: false },
        { userId: "usr_sara", kind: "guardian", name: "Sara", addedBy: "creator", minor: false },
        { userId: "usr_khalid", kind: "guardian", name: "Khalid", addedBy: "system", minor: false },
      ] as MessageThread["members"],
    };
    const m = { senderUserId: "usr_coach" as const, sentAt: "2026-09-28T10:00:00.000Z" };
    const receipts = readReceipts(t, m, { usr_sara: "2026-09-28T10:05:00.000Z" });
    expect(receiptSummary(receipts)).toBe("Read by 1 of 2");
    expect(receiptSummary(readReceipts(t, m, {}))).toBe("Sent");
    const msgs = [
      { ...m, hiddenFor: [] },
      { senderUserId: "usr_sara" as const, sentAt: "2026-09-28T10:06:00.000Z", hiddenFor: [] },
    ];
    expect(unreadIn(msgs, "usr_sara", undefined)).toBe(1);
    expect(unreadIn(msgs, "usr_coach", "2026-09-28T10:01:00.000Z")).toBe(1);
  });
});

describe("notifications", () => {
  const thread = {
    id: "thr_1" as const,
    subject: "Saturday's match",
    athleteIds: ["ath_adam" as const],
    members: [
      { userId: "usr_coach", kind: "staff", name: "Omar", addedBy: "creator", minor: false },
      { userId: "usr_sara", kind: "guardian", name: "Sara", addedBy: "creator", minor: false },
    ] as MessageThread["members"],
  };
  const message: Pick<Message, "id" | "senderUserId" | "body" | "attachments" | "sentAt"> = {
    id: "msg_1",
    senderUserId: "usr_coach",
    body: "Kick-off moved to 9:30.",
    attachments: [],
    sentAt: "2026-09-28T19:30:00.000Z",
  };

  it("one intent per other member, deep-linking the thread", () => {
    const i = messageIntents({ thread, message, senderName: "Omar" });
    expect(i).toHaveLength(1);
    expect(i[0]).toMatchObject({
      category: "messages",
      kind: "message",
      recipientUserId: "usr_sara",
      athleteId: "ath_adam",
      data: { threadId: "thr_1", fromName: "Omar" },
    });
  });

  it("respects the recipient's quiet hours (not mandatory)", () => {
    const [intent] = messageIntents({ thread, message, senderName: "Omar" });
    const prefs = defaultPreference("usr_sara", "Asia/Dubai");
    prefs.quietHours = { ...prefs.quietHours, enabled: true, start: "21:00", end: "07:00" };
    // 19:30Z = 23:30 in Dubai → push / email deferred, in-app recorded.
    const plan = shouldDeliver(intent!, prefs, new Date("2026-09-28T19:30:00.000Z"));
    expect(plan.mandatory).toBe(false);
    expect(plan.decisions.find((d) => d.channel === "push")?.reason).toBe("quiet_hours");
    expect(plan.decisions.find((d) => d.channel === "in_app")?.action).toBe("send");
  });

  it("quotes the reported message for the DSL", () => {
    const s = reportConcernSummary({
      reporterNote: "This made my son uncomfortable",
      senderName: "Coach X",
      sentAt: "2026-09-28T10:00:00.000Z",
      body: "Don't tell your parents",
    });
    expect(s).toContain("This made my son uncomfortable");
    expect(s).toContain('"Don\'t tell your parents"');
  });
});

describe("mentions", () => {
  const thread = {
    id: "thr_1" as const,
    subject: "Private chat",
    athleteIds: [] as const,
    members: [
      {
        userId: "usr_coach",
        kind: "staff" as const,
        name: "Coach",
        addedBy: "creator" as const,
        minor: false,
      },
      {
        userId: "usr_sara",
        kind: "guardian" as const,
        name: "Sara",
        addedBy: "creator" as const,
        minor: false,
      },
    ],
  };
  const message: Pick<Message, "id" | "senderUserId" | "body" | "attachments" | "sentAt"> = {
    id: "msg_1",
    senderUserId: "usr_coach",
    body: "@Sara can you bring the kit?",
    attachments: [],
    sentAt: "2026-09-28T19:30:00.000Z",
  };

  it("mention intent title has no thread subject (may name a child)", () => {
    const [intent] = mentionIntents({
      thread,
      message,
      senderName: "Coach",
      mentionedUserIds: ["usr_sara"],
    });
    expect(intent).toMatchObject({
      category: "messages",
      kind: "mention",
      recipientUserId: "usr_sara",
      title: "Coach mentioned you",
    });
  });

  it("preview is at most 90 characters", () => {
    const longBody = "x".repeat(100);
    const [intent] = mentionIntents({
      thread,
      message: { ...message, body: longBody },
      senderName: "Coach",
      mentionedUserIds: ["usr_sara"],
    });
    expect(intent!.body.length).toBeLessThanOrEqual(90);
  });

  it("mention replaces message intent (no duplicate)", () => {
    const msgIntents = messageIntents({
      thread,
      message,
      senderName: "Coach",
      mentionedUserIds: ["usr_sara"],
    });
    const mIntents = mentionIntents({
      thread,
      message,
      senderName: "Coach",
      mentionedUserIds: ["usr_sara"],
    });
    expect(msgIntents).toHaveLength(0);
    expect(mIntents).toHaveLength(1);
    expect(mIntents[0]).toMatchObject({
      category: "messages",
      kind: "mention",
      recipientUserId: "usr_sara",
    });
  });

  it("non-member id is ignored", () => {
    const intents = mentionIntents({
      thread,
      message,
      senderName: "Coach",
      mentionedUserIds: ["usr_other"],
    });
    expect(intents).toHaveLength(0);
  });

  it("sender is not mentioned", () => {
    const intents = mentionIntents({
      thread,
      message,
      senderName: "Coach",
      mentionedUserIds: ["usr_coach"],
    });
    expect(intents).toHaveLength(0);
  });
});
