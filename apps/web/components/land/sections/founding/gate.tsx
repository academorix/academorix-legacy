"use client";

import { useMemo, useSyncExternalStore, type ReactNode } from "react";

/** Subscribes to the closing instant: one timer that fires when it passes (if within a timer's reach). */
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
 * Shows `open` until the offer's closing instant, then `ended`. The server already chose which one
 * to send for the moment it rendered; this only catches a page built before the closing date and
 * still served after it, so the form and the offer never outlive the deadline.
 */
export function OfferGate({
  closesAt,
  open,
  ended = null,
}: {
  /** ISO instant (end of 31 December 2026, UAE time). */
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
