import { cloneElement, useEffect, useRef, type ReactElement } from "react";

import type { EventProps } from "../core/catalog";
import type { RegisteredCatalog } from "../core/register";
import { useAnalytics } from "../react/context";

type Handler = (...args: unknown[]) => unknown;
type Events = RegisteredCatalog;

export interface TrackableProps<K extends keyof Events & string> {
  /** The event a press sends (default `click`). */
  event?: K;
  props: EventProps<Events[K]>;
  /** Also send an `impression` the first time ≥50% of the element is visible. */
  impression?: EventProps<Events["impression"]>;
  /** One element: a HeroUI Button / Link (onPress) or a DOM element / next/link (onClick). */
  children: ReactElement<Record<string, unknown>>;
}

/**
 * Tracks a press on its child without changing its markup. React Aria components are
 * tracked through `onPress` (keyboard activation included); anything else through `onClick`.
 * The impression is observed on a `display: contents` wrapper's first element box.
 */
export function Trackable<K extends keyof Events & string = "click">({
  event,
  props,
  impression,
  children,
}: TrackableProps<K>) {
  const analytics = useAnalytics();
  const name = (event ?? "click") as K;
  const via = "onPress" in children.props ? "onPress" : "onClick";
  const original = children.props[via] as Handler | undefined;

  const wrapped = cloneElement(children, {
    [via]: (...args: unknown[]) => {
      analytics?.track(name, props);
      return original?.(...args);
    },
  });

  const box = useRef<HTMLSpanElement>(null);
  const seen = useRef(false);
  const impressionKey = impression ? JSON.stringify(impression) : null;
  useEffect(() => {
    if (!impression || !analytics || seen.current) return;
    const el = box.current?.firstElementChild;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.intersectionRatio >= 0.5) && !seen.current) {
          seen.current = true;
          analytics.track("impression", impression);
          io.disconnect();
        }
      },
      { threshold: [0.5] },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analytics, impressionKey]);

  if (!impression) return wrapped;
  return (
    <span ref={box} style={{ display: "contents" }}>
      {wrapped}
    </span>
  );
}
