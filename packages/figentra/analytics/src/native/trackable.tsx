import { cloneElement, useEffect, useRef, type ReactElement } from "react";

import type { EventProps } from "../core/catalog";
import type { RegisteredCatalog } from "../core/register";
import { useAnalytics } from "../react/context";

type Events = RegisteredCatalog;
type Handler = (...args: unknown[]) => unknown;

export interface NativeTrackableProps<K extends keyof Events & string> {
  event?: K;
  props: EventProps<Events[K]>;
  /** Send an `impression` once, when the element mounts. */
  impression?: EventProps<Events["impression"]>;
  /** One pressable (Button, Pressable, a card) — its `onPress` is wrapped. */
  children: ReactElement<Record<string, unknown>>;
}

/** Tracks a press on its child (wrapping `onPress`) without changing its markup. */
export function Trackable<K extends keyof Events & string = "click">({
  event,
  props,
  impression,
  children,
}: NativeTrackableProps<K>) {
  const analytics = useAnalytics();
  const name = (event ?? "click") as K;
  const original = children.props.onPress as Handler | undefined;
  const seen = useRef(false);
  const key = impression ? JSON.stringify(impression) : null;
  useEffect(() => {
    if (!impression || !analytics || seen.current) return;
    seen.current = true;
    analytics.track("impression", impression);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analytics, key]);

  return cloneElement(children, {
    onPress: (...args: unknown[]) => {
      analytics?.track(name, props);
      return original?.(...args);
    },
  });
}
