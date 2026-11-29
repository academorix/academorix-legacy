/**
 * Sanity configuration for the landing. The project id and dataset are public config (they
 * appear in every CDN URL); the two tokens below are secrets a human sets on the deployment.
 * No value of either ever appears in this repository.
 *
 * - `SANITY_API_READ_TOKEN`    — Viewer token for drafts (Presentation tool / draft mode).
 *                                Unset ⇒ draft mode and visual editing are off.
 * - `SANITY_REVALIDATE_SECRET` — shared secret of the GROQ webhook that calls /api/revalidate.
 *                                Unset ⇒ the route answers 503.
 * - `SANITY_DISABLED=1`        — skip Sanity entirely and serve the local TS snapshot (tests,
 *                                offline builds only; a deployed site never sets it).
 */
export const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || "8h1qe8ww";
export const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || "production";
export const apiVersion = "2025-09-01";
export const studioUrl = process.env.NEXT_PUBLIC_SANITY_STUDIO_URL || "http://localhost:3333";

export const sanityDisabled = process.env.SANITY_DISABLED === "1";

/** Server-only. Never import this into a client component. */
export function readToken(): string | undefined {
  return process.env.SANITY_API_READ_TOKEN || undefined;
}
