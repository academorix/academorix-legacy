// Academorix file contract:
// Purpose: where each kind of remote video work registers how its result is loaded and how its records fail, so the signed worker protocol (batch-runner.ts) can hand a finished job to its kind without importing every kind.
// Boundary: a map of functions only; no Encore, no database; the loaders themselves are kind-loaders.ts's.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md

import type { VideoJob } from "../../../database/entities/entities";
import type { VideoJobKind } from "./kind-jobs-rules.function";

/** How one kind's finished job is loaded, and how its records fail with the job. */
export interface KindLoader {
  /** Load the result as the person who started the job: a refusal code, or null once loaded. */
  load(tenantId: string, job: VideoJob, result: Record<string, unknown>): Promise<string | null>;
  /** The job failed, timed out or was cancelled: the kind's records still waiting fail with it. */
  fail(tenantId: string, job: VideoJob, code: string): Promise<void>;
}

const loaders = new Map<VideoJobKind, KindLoader>();

/** Register the loaders (kind-loaders.ts, once at module load). A match is never registered. */
export function registerKindLoaders(
  entries: Readonly<Partial<Record<Exclude<VideoJobKind, "match">, KindLoader>>>,
): void {
  for (const [kind, loader] of Object.entries(entries))
    if (loader) loaders.set(kind as VideoJobKind, loader);
}

/** The loader of a kind, or null while none is registered. */
export const kindLoader = (kind: VideoJobKind): KindLoader | null => loaders.get(kind) ?? null;
