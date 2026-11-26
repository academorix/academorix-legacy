/*
 * The pure half of the shared page states (R1-10, ui.md "nine data states"): which state a page
 * is in, and when the loading skeleton may appear. A fast load shows no skeleton at all; a screen
 * that is empty, failed, offline or not allowed says so in words and a glyph, never by colour.
 */

export type PageStateKind = "loading" | "empty" | "failed" | "noAccess" | "offline" | "success";

/** The skeleton waits this long, so a quick load never flashes. */
export const PAGE_LOADING_DELAY_MS = 300;

export interface PageStateInput {
  isPending: boolean;
  error?: unknown;
  /** Rows (or the page's own measure of "something here"); undefined while unknown. */
  count?: number;
  /** `navigator.onLine`; false means the device has no connection. */
  online?: boolean;
  /** False when the role may not see this page. */
  canView?: boolean;
}

/**
 * Order matters: no access beats everything (nothing is fetched for it), offline explains a failure
 * that is only the missing connection, a failure beats loading, and an empty list is not an error.
 */
export function resolvePageState(i: PageStateInput): PageStateKind {
  if (i.canView === false) return "noAccess";
  if (i.online === false && (i.isPending || i.error)) return "offline";
  if (i.error) return "failed";
  if (i.isPending) return "loading";
  if (i.count === 0) return "empty";
  return "success";
}

/** Whether the skeleton shows yet: only once `elapsedMs` passes the delay. */
export const loadingVisible = (elapsedMs: number, delay = PAGE_LOADING_DELAY_MS): boolean =>
  elapsedMs >= delay;
