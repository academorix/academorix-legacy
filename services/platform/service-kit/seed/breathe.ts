import { appMeta } from "encore.dev";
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

/**
 * The CI switch that skips the pause: the environment variable below set to "1". It exists for the e2e demo-world job and the
 * full-checks pilot job, which seed a made-up world on a test box with no instance to protect (the pauses add up to minutes of
 * the 15 to 30 the seed takes). It is read from a CI variable only, and it is REFUSED where Encore reports a cloud
 * environment (aws, gcp, azure, encore): there the pause is the memory protection of the 512 MiB instance (see above), so
 * a variable that ever reached such an environment makes the seed fail loudly instead of running without its pauses (fail
 * closed). Only a local environment (encore run / encore test on a box) may skip.
 */
export const SKIP_BREATHE_VARIABLE = "ACADEMORIX_CI_SKIP_BREATHE";

/** True when the pause is skipped; throws when the switch is set in a cloud environment. The inputs are injectable for tests. */
export function breatheSkipped(
  env: Record<string, string | undefined> = process.env,
  cloud: string = appMeta().environment.cloud,
): boolean {
  if (env[SKIP_BREATHE_VARIABLE] !== "1") return false;
  if (cloud !== "local")
    throw new Error(
      `${SKIP_BREATHE_VARIABLE} is set in a cloud environment (${cloud}): refused. The pause between the seed's writes is the ` +
        "memory protection of the production instance; unset the variable.",
    );
  return true;
}

/** Let the last write's subscribers run, then collect (unless the CI switch skips it, local environments only). */
export async function breathe(ms = 750): Promise<void> {
  if (breatheSkipped()) return;
  await new Promise((r) => setTimeout(r, ms));
  collectGarbage();
}
