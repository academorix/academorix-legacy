import type { Notification } from "@academorix/domain";

import type { NotificationCounts, NotificationPage } from "../platform/notifications";

/*
 * Optimistic "mark as read" for the inbox caches: the bell and the badge answer at once, the
 * server's reply (and the refetch on settle) stays the authority. Pure so it is unit-tested.
 */

type InfinitePages = { pages: NotificationPage[]; pageParams: unknown[] };

/** Marks `ids` read in an inbox cache entry (a page or an infinite query's pages). */
export function markReadInInbox<T>(
  data: T,
  ids: ReadonlySet<string>,
  readAt: string,
): { data: T; newlyRead: Notification[] } {
  const newlyRead: Notification[] = [];
  const page = (p: NotificationPage): NotificationPage => {
    const local: Notification[] = [];
    const items = p.items.map((n) => {
      if (!ids.has(n.id) || n.readAt) return n;
      local.push(n);
      return { ...n, readAt };
    });
    newlyRead.push(...local);
    return { ...p, items, counts: local.length ? countsAfterRead(p.counts, local) : p.counts };
  };
  const d = data as unknown;
  if (d && typeof d === "object" && "pages" in d) {
    const src = (d as InfinitePages).pages;
    const pages = src.map(page);
    // Every page carries the same totals, so each moves by all the newly read items.
    const moved = pages.map((p, i) => ({
      ...p,
      counts: countsAfterRead(src[i]!.counts, newlyRead),
    }));
    return { data: { ...d, pages: newlyRead.length ? moved : pages } as T, newlyRead };
  }
  if (d && typeof d === "object" && "items" in d)
    return { data: page(d as NotificationPage) as unknown as T, newlyRead };
  return { data, newlyRead };
}

/** The badge / folder counts after `n` unread notifications became read. */
export function countsAfterRead(
  c: NotificationCounts,
  newlyRead: readonly Notification[],
): NotificationCounts {
  const unreadByCategory = { ...c.unreadByCategory };
  for (const n of newlyRead)
    unreadByCategory[n.category] = Math.max(0, (unreadByCategory[n.category] ?? 0) - 1);
  return {
    ...c,
    unread: Math.max(0, c.unread - newlyRead.length),
    read: c.read + newlyRead.length,
    unreadByCategory,
  };
}
