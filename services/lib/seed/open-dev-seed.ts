import { appMeta } from "encore.dev";

import { openDevSeedAllowed } from "./policy";

/*
 * THE local-dev guard of the open (unauthenticated) tenancy seeds (CTO ruling 28 Nov, ACA-2654):
 * `seed` (POST /dev/seed), `seedWorld` (POST /dev/seed-world), `startSeedWorld`
 * (POST /dev/seed-world/start) and `devFoundingChoice` (POST /dev/tenancy/founding-choice). Each
 * calls it first and answers `not_found` when it says no, so the four stay public only because of
 * it (services/platform/tenancy/AGENTS.md).
 *
 * It reads Encore's runtime metadata, `appMeta().environment`, and nothing else: no environment
 * variable, header, cookie or request field a deployed environment (or a caller) could set, and it
 * takes no argument, so no caller can hand it another environment. The answer is `openDevSeedAllowed`
 * (./policy.ts): Encore's `local` cloud running `encore run` (type "development") or `encore test`
 * (type "test") on this machine — cloud local AND one of those types, both required, so type "test"
 * in any other cloud is refused — never a staging or production name. A deployed environment's cloud
 * is never "local", so every deployed environment (staging, Encore dev, previews, production) is
 * refused. tenancy/dev-seed-guard.test.ts runs all four under staging and production metas.
 */
export function openDevSeedHere(): boolean {
  return openDevSeedAllowed(appMeta().environment);
}
