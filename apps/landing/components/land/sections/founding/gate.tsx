"use client";

import { useMemo, useSyncExternalStore, type ReactNode } from "react";

/** Subscribes to the end instant: one timer that fires when it passes (if within a timer's reach). */
function subscribe(closesAt: string) {
  return (notify: () => void) => {
    const ms = new Date(closesAt).getTime() - Date.now();
    // A timer longer than ~24.8 days overflows; a page is reloaded long before then.
    if (ms <= 0 || ms > 2 ** 31 - 1) return () => {};
    const t = window.setTimeout(notify, ms);
    return () => window.clearTimeout(t);
  };
}

/**
 * Shows `open` until an end instant, then `ended`. The server already chose which one to send for
 * the moment it rendered; this only catches a page built before the end and still served after it.
 * Used for a promotion with an end date (the pricing callout); the founding offer itself has no
 * closing date (ACA-2135).
 */
export function OfferGate({
  closesAt,
  open,
  ended = null,
}: {
  /** ISO instant after which `ended` shows. */
  closesAt: string;
  open: ReactNode;
  ended?: ReactNode;
}) {
  const sub = useMemo(() => subscribe(closesAt), [closesAt]);
  const passed = useSyncExternalStore(
    sub,
    () => Date.now() > new Date(closesAt).getTime(),
    () => false,
  );
  return passed ? ended : open;
}
