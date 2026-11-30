import type { Duration } from "./engine/duration";
import { toMs } from "./engine/duration";
import type { Engine } from "./engine/engine";
import type { MemoryStore } from "./stores/memory-store.store";

export { memoryStore, type MemoryStore } from "./stores/memory-store.store";

/** A clock tests move by hand. Pass `clock.now` as the engine's `now`. */
export function fakeClock(start = new Date("2026-01-01T00:00:00Z")) {
  let t = start.getTime();
  return {
    now: () => new Date(t),
    advance(d: Duration) {
      t += toMs(d);
    },
    set(d: Date) {
      t = Math.max(t, d.getTime());
    },
  };
}

export type FakeClock = ReturnType<typeof fakeClock>;

/**
 * Drives the engine until no work is due. With a clock, it jumps over retry intervals, timers and
 * async-step timeouts; open-ended waits (async steps without a timeout) stop it.
 */
export async function drain(
  engine: Engine,
  mem: MemoryStore,
  clock?: FakeClock,
  { maxTicks = 1000 } = {},
): Promise<number> {
  let ticks = 0;
  for (; ticks < maxTicks; ticks++) {
    if (await engine.tick(100)) continue;
    const next = clock && mem.nextDue();
    if (!next) return ticks;
    clock.set(next);
  }
  throw new Error(`drain: still busy after ${maxTicks} ticks`);
}
