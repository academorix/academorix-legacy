/**
 * The content-source guard (ACA-2546 step 6): a production build fails when landing content
 * resolves from the code snapshot instead of the Sanity dataset.
 *
 * The content loader (`src/constants/marketing/content/index.ts`) reports here every time it serves
 * the bundled snapshot where the dataset should answer:
 *
 *   disabled          `SANITY_DISABLED=1`: every document is the snapshot's;
 *   redesign-default  a REDESIGN DEFAULT: a document, the navigation's menus or phone footer, or a
 *                     part of the site settings the dataset does not carry yet;
 *   old-shape         the shape guard swapped a dataset document the landing cannot draw for the
 *                     snapshot's document of the same type and slug.
 *
 * What the snapshot serves BY DESIGN is never reported: the pinned legal documents and the /legal
 * index (`legal-pin.constant.ts`), the footer's legal lines from COMPANY_FACTS, and prices and plan
 * values, which are tokens the catalogue fills. A build that cannot reach Sanity is already refused
 * in production by `orSnapshot` (`./snapshot.function.ts`).
 *
 * INERT until the seed is imported: the guard acts only when the switch
 * `LANDING_SANITY_CONTENT_REQUIRED=1` is set AND the process is the production deploy build
 * (`next build` with `ACADEMORIX_APP_ENV=production` or `DEPLOY_TARGET=prod`, as `mayServeSnapshot`
 * reads it). Then the first snapshot resolution throws, and the build fails with what resolved
 * from code. Everywhere else (dev, staging, tests, a production build without the switch) a
 * resolution is only recorded (`snapshotResolutions`), never thrown. Turn the switch on in the
 * production build's environment after the import, in the same change that removes the REDESIGN
 * DEFAULTS block and the shape guard.
 */
import { isBuildPhase } from "./snapshot.function";

/** The environment switch that arms the guard (inert unless it is exactly "1"). */
export const CONTENT_SOURCE_SWITCH = "LANDING_SANITY_CONTENT_REQUIRED";

/** Why a piece of content came from the code snapshot. */
export type SnapshotReason = "disabled" | "redesign-default" | "old-shape";

/** One snapshot resolution: why, and what (`<type>:<slug>` or a document part). */
export interface SnapshotResolution {
  reason: SnapshotReason;
  what: string;
}

/** Whether this process is the production deploy build. */
export function isProductionBuild(env: NodeJS.ProcessEnv = process.env): boolean {
  const production = env.ACADEMORIX_APP_ENV === "production" || env.DEPLOY_TARGET === "prod";
  return isBuildPhase(env) && production;
}

/** Whether the guard is armed: the switch is on and this is the production deploy build. */
export function contentSourceGuardArmed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[CONTENT_SOURCE_SWITCH] === "1" && isProductionBuild(env);
}

const seen = new Map<string, SnapshotResolution>();

/** Every snapshot resolution of this process, once each (for a report or a test). */
export function snapshotResolutions(): SnapshotResolution[] {
  return [...seen.values()];
}

/** Forget the recorded resolutions (for a test; a build is one process and never resets). */
export function resetSnapshotResolutions(): void {
  seen.clear();
}

/**
 * Report that `what` resolved from the code snapshot because of `reason`. Records it; when the
 * guard is armed (`contentSourceGuardArmed`), throws so the production build fails.
 */
export function noteSnapshotContent(
  reason: SnapshotReason,
  what: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const key = `${reason}:${what}`;
  if (!seen.has(key)) seen.set(key, { reason, what });
  if (contentSourceGuardArmed(env))
    throw new Error(
      `[content] production build resolved landing content from the code snapshot (${reason}: ${what}). ` +
        `Landing content must come from Sanity: import the seed (apps/academorix/cms scripts/seed.ts, ` +
        `seed-diff.ts) or turn ${CONTENT_SOURCE_SWITCH} off for this build.`,
    );
}
