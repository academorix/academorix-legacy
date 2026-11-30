import { appMeta } from "encore.dev";

/*
 * Source maps cost memory in a 512 MiB container (ACA-2096). Encore starts the backend's Node
 * process with `--enable-source-maps`. The first time any error's `.stack` is read (every 4xx an
 * endpoint answers builds an `APIError`) Node reads the 28 MiB source map of the bundle and decodes
 * all of it into arrays: about 195 MiB of live JavaScript heap, measured, against a heap limit of
 * 259 MiB in a 512 MiB container. The process then died with "Ineffective mark-compacts near heap
 * limit" and every real endpoint answered 503.
 *
 * So outside a developer's machine the backend turns source-map support off at startup: stack
 * frames name the bundle (`main.mjs:line:column`) instead of the TypeScript file, which the
 * bundle's `.map` still maps offline. `ACADEMORIX_SOURCE_MAPS=1` turns it back on (to read one
 * stack on a machine with memory to spare), `=0` forces it off (the memory guard,
 * packages/academorix/cli/src/core/scripts/check/check-backend-rss.script.mjs, runs the local backend this way to measure what staging
 * and production run).
 */

/** Whether mapped stack traces are wanted: a local run yes, any hosted environment no. */
export function sourceMapsWanted(
  env: { cloud: string },
  flag: string | undefined = process.env.ACADEMORIX_SOURCE_MAPS,
): boolean {
  if (flag === "1") return true;
  if (flag === "0") return false;
  return env.cloud === "local";
}

/** Called once, at startup, from `platform/service-kit/errors.ts` (which every service imports). */
export function applyRuntimeMemoryPolicy(
  env: { cloud: string } = appMeta().environment,
  flag: string | undefined = process.env.ACADEMORIX_SOURCE_MAPS,
): boolean {
  const wanted = sourceMapsWanted(env, flag);
  // `setSourceMapsEnabled` exists on every Node the backend runs on (>= 22); the guard is for a
  // test double or a runtime that lacks it, where there is nothing to turn off.
  if (!wanted && typeof process.setSourceMapsEnabled === "function")
    process.setSourceMapsEnabled(false);
  return wanted;
}
