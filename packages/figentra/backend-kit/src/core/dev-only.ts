/*
 * The guard for local-only developer endpoints (`POST /dev/sign-in`, `POST /dev/expire-trial`):
 * exactly Encore's local cloud running a development (`encore run`) or test (`encore test`)
 * environment. Everywhere else — production, a cloud dev env, an ephemeral preview — those
 * endpoints answer `not_found`, as if the path didn't exist.
 */

export interface EncoreEnvironment {
  type: string;
  cloud: string;
}

export function localDevOnly(env: EncoreEnvironment): boolean {
  return env.cloud === "local" && (env.type === "development" || env.type === "test");
}
