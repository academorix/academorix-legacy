// Academorix file contract:
// Purpose: the self-host boot assertion (ACA-3982 waves r2 and r3, fix round 1, CTO 3 Dec): every Encore service calls `assertSelfhostBoot("<name>")` in its encore.service.ts, so a process whose self-host marker and Encore environment name disagree, whose name looks self-hosted without being exactly one of the two (marker or not), or whose image's name is not the host's expected name (`ACADEMORIX_SELFHOST_ENV_NAME`, set by the compose file and academorix-up), refuses to start with one clear error, before it serves anything (no partial boot).
// Boundary: the decision is the region model's (`selfhostBootRefusal` in @academorix/domain, with `isSelfhostEnvName` and the one marker helper `isSelfhostMarker`); this file only reads the two variables and the environment name and throws. The error names the service, the variables and the environment names, never a secret or the marker's value.
// Runtime: node (encore services, at module load of each encore.service.ts; plain unit tests with an injected environment)
// Governing contract: Linear ACA-3982 (Refs ACA-3137); infra/selfhost config.ts `SELFHOST_MARKER`, docker-compose.yml
import {
  SELFHOST_ENV_NAME_VAR,
  SELFHOST_ENV_NAMES,
  SELFHOST_MARKER_NAME,
  selfhostBootRefusal,
  type SelfhostBootRefusal,
} from "@academorix/domain";
import { appMeta } from "encore.dev";

/** The process environment, or a test's stand-in. */
type Env = Readonly<Record<string, string | undefined>>;

const NAMES = SELFHOST_ENV_NAMES.join(" or ");

/** What each refusal says to the operator (names only; never the marker variable's value). */
const WHY: Record<
  SelfhostBootRefusal,
  (envName: string, hostEnvName: string | undefined) => string
> = {
  marker_without_selfhost_name: (envName) =>
    `${SELFHOST_MARKER_NAME}=1 is set but the Encore environment name is ${JSON.stringify(envName)}, not exactly ${NAMES}`,
  selfhost_name_without_marker: (envName) =>
    `the Encore environment name is ${envName} but ${SELFHOST_MARKER_NAME} is not exactly 1`,
  marker_not_exact: () =>
    `${SELFHOST_MARKER_NAME} is set but not exactly 1 (the only marker value; leave it unset off a self-host)`,
  selfhost_name_lookalike: (envName) =>
    `the Encore environment name ${JSON.stringify(envName)} looks self-hosted but is not exactly ${NAMES} (a lookalike name never runs, with or without ${SELFHOST_MARKER_NAME})`,
  host_env_name_mismatch: (envName, hostEnvName) =>
    `${SELFHOST_ENV_NAME_VAR} says this host runs ${JSON.stringify(hostEnvName ?? "")} but the image was built as ${JSON.stringify(envName)} (build-image.sh --env-name); run the image built for this host`,
};

/**
 * The boot error for a service in this environment, or null when it may start: the two good
 * self-hosted pairs (`ACADEMORIX_SELFHOST=1` with exactly `production-selfhost` / `staging-selfhost`,
 * and `ACADEMORIX_SELFHOST_ENV_NAME` unset or exactly that name) and every cell without either
 * variable under a name that is neither self-hosted nor a lookalike of one (Encore Cloud, local, test).
 */
export function selfhostBootError(service: string, env: Env, envName: string): string | null {
  const hostEnvName = env[SELFHOST_ENV_NAME_VAR];
  const refusal = selfhostBootRefusal(env[SELFHOST_MARKER_NAME], envName, hostEnvName);
  if (refusal === null) return null;
  return `[selfhost-boot] ${service} refuses to start (${refusal}): ${WHY[refusal](envName, hostEnvName)}. Fix the container environment or the image's env_name (infra/selfhost RUNBOOK-PROD.md section 12).`;
}

/**
 * Refuse to start this service when the self-host marker, the Encore environment name and the host's
 * expected name disagree (`selfhostBootError`): throws at module load, so Encore never serves a request
 * from it. Called once at the top of every encore.service.ts (the generator writes it; a test holds
 * every service to it).
 */
export function assertSelfhostBoot(
  service: string,
  env: Env = process.env,
  envName: string = appMeta().environment.name,
): void {
  const error = selfhostBootError(service, env, envName);
  if (error !== null) throw new Error(error);
}
