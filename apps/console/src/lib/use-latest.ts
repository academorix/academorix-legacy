import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A ref that always holds the latest value, for event handlers, timers and subscriptions that must
 * not re-run when the value changes. Written after each commit (a layout effect), never during
 * render: assigning `ref.current` while rendering is impure (react/refs) and can hold a value from a
 * render React threw away.
 */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
