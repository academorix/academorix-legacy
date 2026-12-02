import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * The size of an element, kept up to date with one `ResizeObserver` that is disconnected on unmount. Whole
 * pixels only, and no state change when the size is the same, so a screen left on for a day never re-renders
 * for nothing.
 */
export function useBox<T extends HTMLElement>(): [RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const apply = useCallback(
    (w: number, h: number) => setSize((s) => (s.w === w && s.h === h ? s : { w, h })),
    [],
  );
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) apply(Math.round(el.clientWidth), Math.round(el.clientHeight));
  }, [apply]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) apply(Math.round(r.width), Math.round(r.height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [apply]);
  return [ref, size];
}
