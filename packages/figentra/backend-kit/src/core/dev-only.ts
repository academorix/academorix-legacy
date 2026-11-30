/*
 * The guard for local-only developer endpoints (`POST /dev/sign-in`, `POST /dev/expire-trial`,
 * the open seeds): exactly Encore's local cloud running a development (`encore run`) or test
 * (`encore test`) environment. Everywhere else — production, a cloud dev env, an ephemeral
 * preview, staging — those endpoints answer `not_found`, as if the path didn't exist.
 *
 * Its sibling for the Dev tools drawer on the TEST environments (dev, previews, staging; never
 * production) is `testEnvOnly` in the backend (`services/platform/service-kit/test-env-only.ts`): Encore's own
 * environment plus, outside a local run, a verified Cloudflare Access token. Every `/dev/`
 * endpoint calls one of the two first (the ACA-2189 repo check,
 * `services/platform/service-kit/__tests__/dev-endpoints-local-only.test.ts`).
 */

export interface EncoreEnvironment {
  type: string;
  cloud: string;
}

export function localDevOnly(env: EncoreEnvironment): boolean {
  return env.cloud === "local" && (env.type === "development" || env.type === "test");
}
