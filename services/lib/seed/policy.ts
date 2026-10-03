/*
 * Where seed data may be loaded. One rule for every seed endpoint (`/dev/seed`, `/dev/seed-*`,
 * tenancy's `seedTestAcademy`), checked in code against Encore's `appMeta().environment`:
 *
 *   local (`encore run`, `encore test`)   demo world: yes   test academy: yes
 *   Encore "development" environment      demo world: yes   test academy: yes
 *   staging (the environment named        demo world: never test academy: on explicit request
 *     "staging", whatever its type)                         (the private `seedTestAcademy`)
 *   production, preview (ephemeral) and
 *     anything else                       nothing, ever
 *
 * A refused seed answers `not_found`, as if the endpoint did not exist.
 */

/** The fields of Encore's `EnvironmentMeta` the policy reads. */
export interface SeedEnvironment {
  name: string;
  type: string;
  cloud: string;
}

/**
 * `demo` — the demo world (Elite Sports Academy, Ace Tennis Club, demo accounts and their
 * records). `test-academy` — one empty, clearly labelled academy for testing in staging.
 */
export type SeedKind = "demo" | "test-academy";

export const STAGING_ENVIRONMENT = "staging";

export const isStaging = (env: SeedEnvironment): boolean =>
  env.name.trim().toLowerCase() === STAGING_ENVIRONMENT;

/** Local development / test runs, or an Encore environment of type "development". */
const isDevelopment = (env: SeedEnvironment): boolean =>
  !isStaging(env) && (env.type === "development" || (env.cloud === "local" && env.type === "test"));

/** Whether `kind` may be seeded in `env`. Production never seeds. */
export function seedAllowed(env: SeedEnvironment, kind: SeedKind): boolean {
  if (kind === "demo") return isDevelopment(env);
  return isDevelopment(env) || isStaging(env);
}
