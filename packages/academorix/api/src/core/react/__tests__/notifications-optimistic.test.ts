import type { Notification } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { NotificationCounts, NotificationPage } from "#core/platform/notifications";
import { countsAfterRead, markReadInInbox } from "../notifications-optimistic";

const n = (id: string, readAt: string | null = null) =>
  ({ id, category: "schedule", readAt }) as unknown as Notification;
const counts = (unread: number): NotificationCounts =>
  ({ unread, read: 0, archived: 0, unreadByCategory: { schedule: unread } }) as NotificationCounts;
const page = (items: Notification[]): NotificationPage => ({
  items,
  nextCursor: null,
  counts: counts(items.filter((i) => !i.readAt).length),
});

describe("markReadInInbox", () => {
  it("marks only the unread ids read and moves the counts", () => {
    const r = markReadInInbox(page([n("a"), n("b"), n("c", "t")]), new Set(["a", "c"]), "now");
    expect(r.data.items.map((i) => i.readAt)).toEqual(["now", null, "t"]);
    expect(r.newlyRead.map((i) => i.id)).toEqual(["a"]);
    expect(r.data.counts.unread).toBe(1);
    expect(r.data.counts.read).toBe(1);
  });

  it("handles an infinite query's pages", () => {
    const d = { pages: [page([n("a")]), page([n("b")])], pageParams: [null, "x"] };
    const r = markReadInInbox(d, new Set(["b"]), "now");
    expect(r.data.pages[1]!.items[0]!.readAt).toBe("now");
    expect(r.data.pages[0]!.items[0]!.readAt).toBeNull();
    expect(r.data.pages[0]!.counts.read).toBe(1); // the first page's totals move too
  });
});

describe("countsAfterRead", () => {
  it("never goes below zero", () => {
    expect(countsAfterRead(counts(0), [n("a")]).unread).toBe(0);
  });
});
