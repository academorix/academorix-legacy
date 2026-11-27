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

/**
 * The id of the footer's legal row (`shell/footer.tsx`). Every phone sticky bar watches it: the bar
 * hides once the legal line is in view, so it never covers the page's last line (ACA-2360).
 */
export const FOOTER_LEGAL_ID = "ld-foot-legal";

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
 * The bar shows once the hero (`heroId`) is above the viewport and no target (`targetId`: one id, a
 * list or none) is on screen. A missing hero counts as scrolled away; a missing target is never on
 * screen. `firstEntryOnly` reads only the first entry of each observer batch (a bar that watches the
 * hero alone).
 */
export function createStickyWatch(
  env: WatchEnv,
  heroId: string,
  targetId: string | readonly string[] | null,
  firstEntryOnly = false,
): StickyWatch {
  let heroGone = false;
  const targetIds: readonly string[] =
    targetId === null ? [] : typeof targetId === "string" ? [targetId] : targetId;
  /** The targets on screen now. */
  const onScreen = new Set<unknown>();
  let shown = false;
  const listeners = new Set<() => void>();
  const update = () => {
    const next = heroGone && onScreen.size === 0;
    if (next === shown) return;
    shown = next;
    for (const l of listeners) l();
  };
  let stop: (() => void) | null = null;
  const start = () => {
    const hero = env.getElementById(heroId);
    const targets: unknown[] = targetIds
      .map((id) => env.getElementById(id))
      .filter((el) => el != null);
    const io = env.observer((entries) => {
      for (const e of firstEntryOnly ? entries.slice(0, 1) : entries) {
        if (e.target === hero) heroGone = !e.isIntersecting && e.boundingClientRect.top < 0;
        else if (targets.includes(e.target)) {
          if (e.isIntersecting) onScreen.add(e.target);
          else onScreen.delete(e.target);
        }
      }
      update();
    });
    if (hero) io.observe(hero);
    else heroGone = true;
    for (const t of targets) io.observe(t);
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
