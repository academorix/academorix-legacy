import {
  inFolder,
  type DeepLink,
  type InlineAction,
  type Notification,
  type NotificationCategory,
  type NotificationCategoryModule,
  notificationCategoryOffered,
} from "./notifications";

/*
 * The notification inbox's rules, shared by the console bell (a drawer) and the mobile inbox
 * (spec 033 / 4.23). Folders (`inFolder`), the unread count (`unreadCount`) and the module
 * check (`notificationCategoryOffered`) already live in `./notifications`; this adds what both
 * apps wrote twice: what opening a row or pressing an action does, the bell's badge text and
 * the category filter list. Pure: it plans, the app marks read, navigates or calls the API.
 * A notification may name a child, so only ids, flags and paths go in and out, never its text.
 */

export type InboxTarget = "console" | "mobile";

/** The mobile inbox itself: a deep link back to it would only reload the screen. */
const MOBILE_INBOX_PATH = "/notifications";

/** An in-app path ("/events/x"): one leading slash, no scheme, no protocol-relative "//". */
export function isInternalPath(path: unknown): path is string {
  return typeof path === "string" && /^\/(?!\/)[^\s\\]*$/.test(path);
}

/** The app path a row leads to in `target`, or null when it has none or none that is safe. */
export function inboxLinkTarget(
  n: Pick<Notification, "deepLink">,
  target: InboxTarget,
): string | null {
  const path = (n.deepLink as DeepLink | null)?.[target];
  if (!isInternalPath(path)) return null;
  if (target === "mobile" && path === MOBILE_INBOX_PATH) return null;
  return path;
}

export interface InboxPlan {
  /** Mark this notification read before leaving. */
  markRead: boolean;
  /** Where to go, or null to stay. */
  href: string | null;
}

/** Whether a row is unread: archived rows are out of the unread folder, so never unread. */
export const isUnread = (n: Pick<Notification, "readAt" | "archivedAt">): boolean =>
  inFolder(n, "unread");

/** Opening a row: mark it read if it is unread, then go to its deep link. */
export function planOpen(
  n: Pick<Notification, "readAt" | "archivedAt" | "deepLink">,
  target: InboxTarget,
): InboxPlan {
  return { markRead: isUnread(n), href: inboxLinkTarget(n, target) };
}

/**
 * Pressing an inline action. A navigating action (Pay) opens a screen and the inbox never
 * charges: it marks the row read and goes to the invoice's own pay screen on mobile (when the
 * row carries its id) or to the row's deep link. Any other action is an API call: `act`.
 */
export function planAction(
  n: Pick<Notification, "readAt" | "archivedAt" | "deepLink" | "data">,
  action: Pick<InlineAction, "kind" | "navigates">,
  target: InboxTarget,
): ({ act: false } & InboxPlan) | { act: true } {
  if (!action.navigates && action.kind !== "pay") return { act: true };
  const invoiceId = n.data.invoiceId;
  const payPath =
    target === "mobile" && action.kind === "pay" && typeof invoiceId === "string" && invoiceId
      ? `/pay/${encodeURIComponent(invoiceId)}`
      : null;
  return { act: false, markRead: isUnread(n), href: payPath ?? inboxLinkTarget(n, target) };
}

/** The bell's badge: nothing for zero (or a bad number), the count up to 99, then "99+". */
export function unreadBadgeText(unread: number | null | undefined): string | null {
  if (typeof unread !== "number" || !Number.isFinite(unread) || unread < 1) return null;
  const whole = Math.floor(unread);
  return whole > 99 ? "99+" : String(whole);
}

/** The category filters to list: every category whose module is on, in the catalogue's order. */
export function offeredCategories(
  categories: readonly NotificationCategory[],
  moduleOn: (module: NotificationCategoryModule) => boolean,
): NotificationCategory[] {
  return categories.filter((c) => notificationCategoryOffered(c, moduleOn));
}
