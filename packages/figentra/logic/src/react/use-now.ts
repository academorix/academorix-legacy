import { useEffect, useState } from "react";

/** Calls `onTick` every `ms`; the returned function stops it. The hook's one timer, kept apart so it can be tested. */
export function tickEvery(
  ms: number,
  onTick: () => void,
  schedule: (fn: () => void, ms: number) => unknown = (fn, delay) => setInterval(fn, delay),
  cancel: (id: unknown) => void = (id) => clearInterval(id as ReturnType<typeof setInterval>),
): () => void {
  const id = schedule(onTick, ms);
  return () => cancel(id);
}

/**
 * The current time as a state, so a component never calls `new Date()` while rendering: the value
 * is read when the component first renders and again every `intervalMs` (default one minute), which
 * is enough for the relative and day-level words screens show ("ends in 2 days", "live").
 */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => tickEvery(intervalMs, () => setNow(new Date())), [intervalMs]);
  return now;
}
