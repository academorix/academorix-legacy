import { useState } from "react";

/**
 * The time the component first rendered (epoch ms), fixed for its life. Reading the clock during
 * render gives a new value on every render (react/purity): a screen's "now" and "today" are the
 * moment it opened. A view that must tick keeps its own interval.
 */
export function useNow(): number {
  const [now] = useState(() => Date.now());
  return now;
}
