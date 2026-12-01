import {
  isProduction,
  isStagingFamily,
  type SeedEnvironment,
} from "../../../../../../platform/service-kit/seed/policy";

/*
 * Where the coach live view's fake remote provider may run (ACA-2833, ADR 0081). Pure, with no Encore runtime, so a
 * plain unit test proves it (`live-provider.test.ts`); `live-provider-registry.ts` applies it to this process.
 *
 * Encore types staging, and even production-gcp, as "development", so the environment type alone never lets the fake
 * in: a staging-family or production name (lib/seed/policy) refuses it first, and then only an `encore test` run or a
 * developer's own machine allows it. Every cloud environment (staging, production, dev, a preview) gets none.
 */
export function fakeLiveAllowed(env: SeedEnvironment): boolean {
  if (isProduction(env) || isStagingFamily(env)) return false;
  return env.type === "test" || env.cloud === "local";
}
