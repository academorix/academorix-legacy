import { useEffect, useState } from "react";

/*
 * A clock that ticks every `everyMs` (a second by default) while `active`, so a timer or a countdown moves
 * between two answers of the server. One tick at once when it turns on again; nothing runs while it is off.
 * The value is `Date.now()` at the last tick.
 */
export function useTick(active: boolean, everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [active, everyMs]);
  return now;
}
