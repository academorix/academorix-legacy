// Academorix file contract:
// Purpose: the server's answer to "where was this video analysed?" — `processedIn` on every analysis read ("doha" | "eu" | "us", or null for the demo engine), from the job that made the result: its runner and the region its Cloud Run execution ran in.
// Boundary: a pure function over the job row's runner and external id; no Encore, no database, no network. The apps only draw the answer ("Analysed on secure servers in the EU"); they never work it out from a runner name (AGENTS.md rule 5).
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md (Addendum: EU GPU processing)

import { CLOUD_RUN_REGION, executionRegion, GPU_REGIONS } from "./cloudrun-client";

/*
 * The owner's EU GPU decision (27 Nov 2026, FIG-88): GPU processing in the EU (with a US fallback) is
 * allowed and ALWAYS disclosed; the stored video stays in Doha. So every read that returns analysis
 * output says where it was processed:
 *
 *   "doha"  the CPU Cloud Run job in me-central1 (runner "cloudrun")
 *   "eu"    the GPU Cloud Run job in europe-west4 (runner "cloudrun-gpu")
 *   "us"    the GPU fallback job in us-central1 (runner "cloudrun-gpu", `video.gpu.usFallback` on)
 *   null    nothing real ran: the demo engine (the fake), the developer machine ("rfdetr", never
 *           deployed), the superseded batch seam, or no run yet
 *
 * The GPU place comes from the execution's own name (`projects/…/locations/<region>/jobs/…`), which
 * Cloud Run gave back when the job started, so a fallback run says "us" even though the flag asked
 * for the EU. A GPU run whose execution name is missing or in an unknown region answers null rather
 * than guess.
 */

export const PROCESSED_IN = ["doha", "eu", "us"] as const;
export type ProcessedIn = (typeof PROCESSED_IN)[number];

/** Where a job's result was processed, from its runner and its execution name. */
export function processedIn(
  runner: string | null | undefined,
  externalId: string | null | undefined,
): ProcessedIn | null {
  const r = (runner ?? "").trim();
  if (r === "cloudrun") {
    // The CPU job is validated to me-central1 at load; an execution elsewhere would be a bug.
    const region = executionRegion(externalId);
    return region === null || region === CLOUD_RUN_REGION ? "doha" : null;
  }
  if (r !== "cloudrun-gpu") return null;
  const region = executionRegion(externalId);
  if (region === GPU_REGIONS.eu) return "eu";
  if (region === GPU_REGIONS.us) return "us";
  return null;
}
