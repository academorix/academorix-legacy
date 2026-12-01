import { describe, expect, it } from "vitest";

import {
  checkCanEdit,
  DEFAULT_EDIT_WINDOW_MINUTES,
  editWindow,
  inThreadFolder,
  replyQuote,
  summarizeReactions,
  validateReaction,
} from "../chat";

const now = new Date("2026-10-18T10:00:00.000Z");

describe("reactions", () => {
  it("accepts one emoji, rejects text", () => {
    expect(validateReaction("👍")).toBeNull();
    expect(validateReaction("👍🏽")).toBeNull();
    expect(validateReaction("👨‍👩‍👧")).toBeNull();
    expect(validateReaction("ok")).not.toBeNull();
    expect(validateReaction("👍 nice")).not.toBeNull();
    expect(validateReaction("")).not.toBeNull();
  });

  it("groups per emoji in first-reacted order", () => {
    const s = summarizeReactions(
      [
        { userId: "b", emoji: "❤️", at: "2026-10-18T09:02:00Z" },
        { userId: "a", emoji: "👍", at: "2026-10-18T09:00:00Z" },
        { userId: "me", emoji: "👍", at: "2026-10-18T09:01:00Z" },
      ],
      "me",
      (id) => id.toUpperCase(),
    );
    expect(s).toEqual([
      { emoji: "👍", count: 2, mine: true, names: ["A", "ME"] },
      { emoji: "❤️", count: 1, mine: false, names: ["B"] },
    ]);
  });
});

describe("edits", () => {
  const m = { senderUserId: "me", sentAt: "2026-10-18T09:50:00.000Z" };

  it("only the sender, only inside the window", () => {
    expect(checkCanEdit(m, "me", now, 15)).toBeNull();
    expect(checkCanEdit(m, "other", now, 15)).not.toBeNull();
    expect(checkCanEdit(m, "me", now, 5)).not.toBeNull();
    expect(checkCanEdit(m, "me", now, 0)).toMatch(/turned off/);
  });

  it("clamps the academy setting", () => {
    expect(editWindow(undefined)).toBe(DEFAULT_EDIT_WINDOW_MINUTES);
    expect(editWindow(-1)).toBe(DEFAULT_EDIT_WINDOW_MINUTES);
    expect(editWindow(0)).toBe(0);
    expect(editWindow(99_999)).toBe(1440);
  });
});

describe("replies", () => {
  it("quotes the original, or nothing once it's gone", () => {
    expect(replyQuote(undefined)).toBeNull();
    expect(
      replyQuote({ id: "msg_1", senderName: "Sam", body: "x".repeat(200), attachments: 0 }),
    ).toMatchObject({ messageId: "msg_1", senderName: "Sam", preview: "x".repeat(90) });
    expect(replyQuote({ id: "msg_2", senderName: "Sam", body: " ", attachments: 2 })?.preview).toBe(
      "2 attachments",
    );
  });
});

describe("pin / archive", () => {
  const t = (o: Partial<{ unread: number; pinned: boolean; archived: boolean }>) => ({
    unread: 0,
    pinned: false,
    archived: false,
    ...o,
  });

  it("archived threads leave every folder but archived", () => {
    expect(inThreadFolder(t({ archived: true }), undefined)).toBe(false);
    expect(inThreadFolder(t({ archived: true, unread: 2 }), "unread")).toBe(false);
    expect(inThreadFolder(t({ archived: true }), "archived")).toBe(true);
    expect(inThreadFolder(t({ pinned: true }), "pinned")).toBe(true);
    expect(inThreadFolder(t({}), "pinned")).toBe(false);
    expect(inThreadFolder(t({ unread: 1 }), "unread")).toBe(true);
  });
});
