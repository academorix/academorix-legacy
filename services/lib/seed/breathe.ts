import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

/*
 * A pause between the review seed's writes (tenancy/review-run.ts). Production runs all services
 * in ONE 512 MiB instance; measured in encore test (tenancy/review-run-memory.test.ts), one
 * world build left ~100 MB of garbage on the heap before V8 collected it, on top of a ~420 MB
 * baseline — enough to take the instance down. Waiting for the item's events to drain, then a
 * full collection, keeps the run's peak to about one item's worth.
 */

let gc: (() => void) | null | undefined;

/** A full garbage collection now (no-op where the runtime refuses to expose it). */
export function collectGarbage(): void {
  if (gc === undefined)
    try {
      gc = (globalThis as { gc?: () => void }).gc ?? null;
      if (!gc) {
        setFlagsFromString("--expose-gc");
        gc = runInNewContext("gc") as () => void;
      }
    } catch {
      gc = null;
    }
  gc?.();
}

/** Let the last write's subscribers run, then collect. */
export async function breathe(ms = 750): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
  collectGarbage();
}
