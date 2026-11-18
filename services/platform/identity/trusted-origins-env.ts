/*
 * Better Auth reads the process variable `BETTER_AUTH_TRUSTED_ORIGINS` on its own, in every
 * environment, and adds what it lists to the origins it trusts for the cookie session and for
 * every callback / redirect target. The trusted origins of this service come only from code
 * (`authTrustedOrigins`, env-config per environment); a value in the process environment would be
 * an origin nobody reviewed. Outside a local run (`encore run`, `encore test`) the service refuses
 * to start while it is set. Pure: the environment and the local flag are arguments.
 */

export const TRUSTED_ORIGINS_ENV = "BETTER_AUTH_TRUSTED_ORIGINS";

/** Throws when the variable is set (even to a blank) and this is not a local run. Never prints its value. */
export function assertNoTrustedOriginsEnv(
  env: Readonly<Record<string, string | undefined>>,
  local: boolean,
): void {
  if (local) return;
  if (env[TRUSTED_ORIGINS_ENV] === undefined) return;
  throw new Error(
    `${TRUSTED_ORIGINS_ENV} is set in the process environment. Better Auth would trust the origins it lists ` +
      "in every environment; the trusted origins of this service come from code only (env-config). " +
      "Unset it, or add the origin to the environment's configuration in a reviewed change.",
  );
}
