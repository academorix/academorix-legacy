/**
 * What the phone's sticky action bars watch (`home/sticky-bar.tsx`, `oversight/sticky-bar.tsx`):
 * whether the hero's actions have scrolled above the viewport and, optionally, whether a target
 * section is on screen. A tiny external store for `useSyncExternalStore`, so the bars read the page
 * without setting state inside an effect. The first render is always "not shown" (server and
 * client), exactly as the `useState(false)` it replaces.
 *
 * The browser is passed in (`WatchEnv`) so a node test can drive it with fakes.
 */

/** The part of an IntersectionObserverEntry the watch reads. */
export type WatchEntry = {
  target: unknown;
  isIntersecting: boolean;
  boundingClientRect: { top: number };
};

/** The page the watch looks at: element lookup by id and an intersection observer. */
export type WatchEnv = {
  getElementById(id: string): unknown;
  observer(callback: (entries: readonly WatchEntry[]) => void): {
    observe(el: unknown): void;
    disconnect(): void;
  };
};

export type StickyWatch = {
  subscribe(listener: () => void): () => void;
  getSnapshot(): boolean;
};

/** The real page. Only called in the browser (inside `subscribe`). */
export const browserEnv: WatchEnv = {
  getElementById: (id) => document.getElementById(id),
  observer: (callback) => {
    const io = new IntersectionObserver((entries) => callback(entries));
    return {
      observe: (el) => io.observe(el as Element),
      disconnect: () => io.disconnect(),
    };
  },
};

/**
 * The bar shows once the hero (`heroId`) is above the viewport and the target (`targetId`, if any)
 * is not on screen. A missing hero counts as scrolled away. `firstEntryOnly` reads only the first
 * entry of each observer batch (the home bar, which watches one element).
 */
export function createStickyWatch(
  env: WatchEnv,
  heroId: string,
  targetId: string | null,
  firstEntryOnly = false,
): StickyWatch {
  let heroGone = false;
  let targetOn = false;
  let shown = false;
  const listeners = new Set<() => void>();
  const update = () => {
    const next = heroGone && !targetOn;
    if (next === shown) return;
    shown = next;
    for (const l of listeners) l();
  };
  let stop: (() => void) | null = null;
  const start = () => {
    const hero = env.getElementById(heroId);
    const target = targetId ? env.getElementById(targetId) : null;
    const io = env.observer((entries) => {
      for (const e of firstEntryOnly ? entries.slice(0, 1) : entries) {
        if (e.target === hero) heroGone = !e.isIntersecting && e.boundingClientRect.top < 0;
        else if (e.target === target) targetOn = e.isIntersecting;
      }
      update();
    });
    if (hero) io.observe(hero);
    else heroGone = true;
    if (target) io.observe(target);
    stop = () => io.disconnect();
    update();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop?.();
          stop = null;
        }
      };
    },
    getSnapshot: () => shown,
  };
}
