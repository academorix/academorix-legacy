import { useCallback, useEffect, useState } from "react";

export interface InViewOptions {
  /** Share of the element that must show, 0 to 1 (default 0). */
  threshold?: number;
  /** Margin around the viewport, as in `IntersectionObserver` (default none). */
  rootMargin?: string;
  /** Stop watching after the element has shown once (default false). */
  once?: boolean;
}

type ObserverCtor = typeof IntersectionObserver;

/**
 * Watches one element and calls `onChange(true | false)` as it enters and leaves the viewport; the
 * returned function stops it. Where there is no `IntersectionObserver` the element counts as in
 * view, so content is never left hidden.
 */
export function observeInView(
  element: Element,
  onChange: (inView: boolean) => void,
  options: InViewOptions = {},
  Observer: ObserverCtor | undefined = typeof IntersectionObserver === "undefined"
    ? undefined
    : IntersectionObserver,
): () => void {
  if (!Observer) {
    onChange(true);
    return () => {};
  }
  const observer = new Observer(
    (entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      onChange(entry.isIntersecting);
      if (entry.isIntersecting && options.once) observer.disconnect();
    },
    { threshold: options.threshold ?? 0, rootMargin: options.rootMargin },
  );
  observer.observe(element);
  return () => observer.disconnect();
}

/** `ref` for the element, and whether it is in view now. */
export function useInView<T extends Element = HTMLElement>(options: InViewOptions = {}) {
  const [element, setElement] = useState<T | null>(null);
  const [inView, setInView] = useState(false);
  const { threshold, rootMargin, once } = options;
  useEffect(() => {
    if (!element) return;
    return observeInView(element, setInView, { threshold, rootMargin, once });
  }, [element, threshold, rootMargin, once]);
  const ref = useCallback((node: T | null) => setElement(node), []);
  return { ref, inView };
}
