/*
 * Environment for the API e2e project (apps/academorix/journeys/src/__tests__/api). The suite talks to a REAL Encore backend
 * (`encore run`, seeded with `POST /dev/seed`); nothing is baked in.
 *
 *   API_URL                   the Encore API origin (default http://localhost:4000; E2E_API_URL
 *                             is honoured too, so one export serves the journeys and this suite)
 *   ACADEMORIX_DEMO_PASSWORD  only needed to SEED (packages/academorix/cli/src/core/scripts/api/api-e2e.sh passes it to
 *                             /dev/seed). Sessions are minted by the local-only POST /dev/sign-in,
 *                             so the suite itself never needs the password.
 *   API_SWEEP_WRITES=0        sweeps run GET endpoints only (default: writes too, against the
 *                             disposable local database)
 *   API_SWEEP_SERVICE=a,b     restrict the generated sweeps to these services
 *   API_SWEEP_BASELINE=write  every 4xx without a stable code is accepted and the reporter
 *                             rewrites apps/academorix/journeys/src/__tests__/api/stable-code-baseline.json from the run
 *                             (entries outside the run's services / writes are kept)
 */
const trimSlash = (s: string): string => s.replace(/\/+$/, "");

export const API_URL = trimSlash(
  process.env.API_URL ?? process.env.E2E_API_URL ?? "http://localhost:4000",
);

export const isLocalApi = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(API_URL);

export const sweepWrites = process.env.API_SWEEP_WRITES !== "0";

export const writeBaseline = process.env.API_SWEEP_BASELINE === "write";

export const sweepServices: string[] | null = process.env.API_SWEEP_SERVICE
  ? process.env.API_SWEEP_SERVICE.split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : null;

/** Academy names of the demo world (services/platform/service-kit/seed/demo-world.ts). */
export const ELITE = "Elite Sports Academy";
export const ACE = "Ace Tennis Club";
