import { appMeta } from "encore.dev";

import {
  isPreviewEnvironment,
  isProduction,
  isStaging,
  type SeedEnvironment,
} from "../seed/policy";

/*
 * Where provider fakes may exist (docs/plans/provider-fakes.md, ADR 0028). One rule for every
 * override seam, fake, recorded inbox, replay endpoint and preview provider selection:
 *
 *   environment                              fakes may run    providers selected
 *   `encore test`                            yes              the test asks (`fakeSms()` …)
 *   PR preview (Encore "ephemeral")          yes              `fake` for every integration
 *   local `encore run`, dev, staging,
 *   production, anything else                NEVER            live (real adapters)
 *
 * Checked in code against Encore's `appMeta().environment`, never against input. A refusal is a
 * `FakesRefusedError` (a seam call) or `not_found` (an endpoint, as if it did not exist).
 */

export type FakeEnvironment = SeedEnvironment;

/** `encore test` (never a staging / production environment, whatever its type says). */
export const isTestEnvironment = (env: FakeEnvironment): boolean =>
  env.type === "test" && !isProduction(env) && !isStaging(env);

/** Whether fakes may run in `env`: `encore test` and PR previews only. */
export const fakesAllowed = (env: FakeEnvironment = appMeta().environment): boolean =>
  isTestEnvironment(env) || isPreviewEnvironment(env);

export class FakesRefusedError extends Error {
  constructor(what: string, env: FakeEnvironment) {
    super(`${what} runs only in \`encore test\` and PR previews, not in "${env.name}"`);
    this.name = "FakesRefusedError";
  }
}

/** Guard for an override seam / fake constructor. @throws FakesRefusedError */
export function assertFakesAllowed(what: string, env: FakeEnvironment = appMeta().environment) {
  if (!fakesAllowed(env)) throw new FakesRefusedError(what, env);
}

export type ProviderMode = "live" | "fake";

/**
 * What an environment's provider registries use: `fake` in a PR preview (no secret needed,
 * nothing real is sent), `live` everywhere else. `encore test` stays `live` — a test asks for
 * the fake it wants (`fakeSms()`), so a test that forgets still hits the simulated defaults.
 */
export const providerModeFor = (env: FakeEnvironment): ProviderMode =>
  isPreviewEnvironment(env) ? "fake" : "live";

/**
 * Select a provider mode at startup / first use. Asking for `fake` where fakes may not run
 * fails here, loudly — a configuration that picked `fake` in staging or production never boots.
 * @throws FakesRefusedError
 */
export function selectProviderMode(
  requested: ProviderMode,
  env: FakeEnvironment = appMeta().environment,
): ProviderMode {
  if (requested === "fake") assertFakesAllowed("the fake provider", env);
  return requested;
}

/** Whether this environment's registries answer with fakes (a PR preview). */
export const fakeProvidersSelected = (env: FakeEnvironment = appMeta().environment): boolean =>
  selectProviderMode(providerModeFor(env), env) === "fake";
