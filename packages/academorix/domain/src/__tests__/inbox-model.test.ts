import { describe, expect, it } from "vitest";

import {
  inboxLinkTarget,
  isInternalPath,
  isUnread,
  offeredCategories,
  planAction,
  planOpen,
  unreadBadgeText,
} from "../inbox-model";
import { NOTIFICATION_CATEGORIES } from "../notifications";

const link = { mobile: "/events/e1", console: "/schedule/events/e1" };
const unread = { readAt: null, archivedAt: null, deepLink: link };
const read = { readAt: "2026-11-01T00:00:00.000Z", archivedAt: null, deepLink: link };
const archived = {
  readAt: null,
  archivedAt: "2026-11-02T00:00:00.000Z",
  deepLink: link,
};

describe("isInternalPath", () => {
  it("accepts an in-app path with a query", () => {
    expect(isInternalPath("/competition/match-live?fixture=f1")).toBe(true);
    expect(isInternalPath("/")).toBe(true);
  });

  it("refuses anything that could leave the app", () => {
    expect(isInternalPath("https://evil.example/x")).toBe(false);
    expect(isInternalPath("//evil.example/x")).toBe(false);
    expect(isInternalPath("javascript:alert(1)")).toBe(false);
    expect(isInternalPath("/a b")).toBe(false);
    expect(isInternalPath("/\\evil")).toBe(false);
    expect(isInternalPath("")).toBe(false);
    expect(isInternalPath(null)).toBe(false);
  });
});

describe("inboxLinkTarget", () => {
  it("picks the link for the app", () => {
    expect(inboxLinkTarget({ deepLink: link }, "console")).toBe("/schedule/events/e1");
    expect(inboxLinkTarget({ deepLink: link }, "mobile")).toBe("/events/e1");
  });

  it("is null without a deep link", () => {
    expect(inboxLinkTarget({ deepLink: null }, "console")).toBeNull();
  });

  // Console copy went to any string; mobile skipped its own inbox. Both rules apply now.
  it("is null for an unsafe path (the console copy followed any string)", () => {
    expect(
      inboxLinkTarget({ deepLink: { mobile: "/x", console: "https://evil.example" } }, "console"),
    ).toBeNull();
  });

  it("is null for the mobile inbox itself, but not on console", () => {
    const self = { mobile: "/notifications", console: "/notifications" };
    expect(inboxLinkTarget({ deepLink: self }, "mobile")).toBeNull();
    expect(inboxLinkTarget({ deepLink: self }, "console")).toBe("/notifications");
  });
});

describe("isUnread", () => {
  it("is unread only while not read and not archived", () => {
    expect(isUnread(unread)).toBe(true);
    expect(isUnread(read)).toBe(false);
    expect(isUnread(archived)).toBe(false);
  });
});

describe("planOpen", () => {
  it("marks an unread row read and goes to the link", () => {
    expect(planOpen(unread, "console")).toEqual({ markRead: true, href: "/schedule/events/e1" });
    expect(planOpen(unread, "mobile")).toEqual({ markRead: true, href: "/events/e1" });
  });

  it("does not mark a read row again, but still goes", () => {
    expect(planOpen(read, "mobile")).toEqual({ markRead: false, href: "/events/e1" });
  });

  // Console marked any row with no readAt; mobile only unread, not archived. Mobile's wins.
  it("does not mark an archived row read (the console copy did)", () => {
    expect(planOpen(archived, "console").markRead).toBe(false);
  });

  it("stays put with no link", () => {
    expect(planOpen({ ...unread, deepLink: null }, "mobile")).toEqual({
      markRead: true,
      href: null,
    });
  });
});

describe("planAction", () => {
  const rsvp = { kind: "rsvp_going", navigates: false } as const;
  const pay = { kind: "pay", navigates: true } as const;

  it("an answer is an API call, not a navigation", () => {
    expect(planAction({ ...unread, data: {} }, rsvp, "console")).toEqual({ act: true });
    expect(planAction({ ...unread, data: {} }, rsvp, "mobile")).toEqual({ act: true });
  });

  it("pay on mobile opens the invoice's pay screen and marks read", () => {
    expect(planAction({ ...unread, data: { invoiceId: "inv_1" } }, pay, "mobile")).toEqual({
      act: false,
      markRead: true,
      href: "/pay/inv_1",
    });
  });

  it("pay on mobile encodes the id (the mobile copy put it in the path raw)", () => {
    const r = planAction({ ...unread, data: { invoiceId: "a/b?c" } }, pay, "mobile");
    expect(r).toMatchObject({ href: "/pay/a%2Fb%3Fc" });
  });

  it("pay without an invoice id on mobile falls back to the deep link", () => {
    expect(planAction({ ...unread, data: {} }, pay, "mobile")).toMatchObject({
      href: "/events/e1",
    });
    expect(planAction({ ...unread, data: { invoiceId: 5 } }, pay, "mobile")).toMatchObject({
      href: "/events/e1",
    });
  });

  it("a navigating action on console goes to the deep link", () => {
    expect(planAction({ ...unread, data: { invoiceId: "inv_1" } }, pay, "console")).toEqual({
      act: false,
      markRead: true,
      href: "/schedule/events/e1",
    });
  });

  // Mobile marked read even an already-read row on Pay; marking only unread is enough.
  it("does not mark an already read row again (the mobile copy always did)", () => {
    expect(planAction({ ...read, data: { invoiceId: "inv_1" } }, pay, "mobile")).toMatchObject({
      markRead: false,
    });
  });

  it("treats a pay action as navigating even if the flag is missing (the mobile copy keyed on kind)", () => {
    expect(
      planAction(
        { ...unread, data: { invoiceId: "inv_1" } },
        { kind: "pay", navigates: false },
        "mobile",
      ),
    ).toMatchObject({ act: false });
  });
});

describe("unreadBadgeText", () => {
  it("is null for zero, negative and bad numbers", () => {
    expect(unreadBadgeText(0)).toBeNull();
    expect(unreadBadgeText(-3)).toBeNull();
    expect(unreadBadgeText(Number.NaN)).toBeNull();
    expect(unreadBadgeText(null)).toBeNull();
    expect(unreadBadgeText(undefined)).toBeNull();
  });

  it("is the count up to 99 and 99+ beyond", () => {
    expect(unreadBadgeText(1)).toBe("1");
    expect(unreadBadgeText(99)).toBe("99");
    expect(unreadBadgeText(100)).toBe("99+");
    expect(unreadBadgeText(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("offeredCategories", () => {
  it("leaves the community category out while its module is off", () => {
    const off = offeredCategories(NOTIFICATION_CATEGORIES, () => false);
    expect(off).not.toContain("community");
    expect(off.length).toBe(NOTIFICATION_CATEGORIES.length - 1);
  });

  it("lists everything, in order, when the modules are on", () => {
    expect(offeredCategories(NOTIFICATION_CATEGORIES, () => true)).toEqual([
      ...NOTIFICATION_CATEGORIES,
    ]);
  });
});
