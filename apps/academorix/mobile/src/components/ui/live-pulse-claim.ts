/*
 * Who may loop (cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md section 6: "at most one halo per
 * screen"). Every live pulse that wants to loop registers here; only the newest one still mounted
 * holds the loop, the others show their settled state. The newest wins because the screen on top of
 * a stack mounts after the screens below it. Pure (no React), so it is tested without React Native.
 */
export interface HaloRegistry {
  /** Registers `id`; returns the function that releases it. */
  claim: (id: number) => () => void;
  /** The id that holds the loop now, or null. */
  owner: () => number | null;
  subscribe: (listener: () => void) => () => void;
}

export function createHaloRegistry(): HaloRegistry {
  const order: number[] = [];
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of listeners) l();
  };
  return {
    claim: (id) => {
      if (!order.includes(id)) order.push(id);
      notify();
      return () => {
        const at = order.indexOf(id);
        if (at >= 0) order.splice(at, 1);
        notify();
      };
    },
    owner: () => (order.length ? (order[order.length - 1] ?? null) : null),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The app's one registry. */
export const haloRegistry = createHaloRegistry();
