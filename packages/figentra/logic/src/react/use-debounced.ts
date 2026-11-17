import { useEffect, useState } from "react";

/** Runs `set(value)` after `ms`; the returned function cancels it. The hook's one timer, kept apart so it can be tested. */
export function settleAfter<T>(value: T, ms: number, set: (value: T) => void): () => void {
  const timer = setTimeout(() => set(value), ms);
  return () => clearTimeout(timer);
}

/** `value`, settled for `ms`: keeps a search box from issuing a request per keystroke. */
export function useDebounced<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => settleAfter(value, ms, setSettled), [value, ms]);
  return settled;
}
