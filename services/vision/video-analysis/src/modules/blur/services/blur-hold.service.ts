// Academorix file contract:
// Purpose: where the Doha blur pass registers how a GPU job finds or starts its blur, so the match pipeline and the kind jobs can hold a GPU job on its blur without importing the blur module (which runs jobs through them).
// Boundary: one registered function; no Encore runtime of its own, no database; unregistered, every GPU job is refused (fail closed).
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { APIError } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import type { VideoBlur } from "../functions/blur-entities.function";
import type { KindInput } from "../../kind/services/kind-input.service";

type Caller = AuthData & { tenantID: string };

/** Find a reusable blur of this file, or start one on the Doha CPU job (blur.ts `blurForGpu`). */
export type BlurForGpu = (
  a: Caller,
  source: KindInput,
  footageS: number | null,
) => Promise<VideoBlur>;

let registered: BlurForGpu | null = null;

/** Register the blur pass (blur.ts, once at module load). */
export function registerBlurForGpu(fn: BlurForGpu): void {
  registered = fn;
}

/**
 * The blur a GPU job of this file waits on. With no blur pass registered (a deploy fault) the GPU
 * job is refused: no GPU job is ever created without a blur to wait on.
 */
export async function blurForGpuJob(
  a: Caller,
  source: KindInput,
  footageS: number | null,
): Promise<VideoBlur> {
  if (!registered)
    throw APIError.unavailable("GPU video work needs the Doha blur pass, not loaded");
  return registered(a, source, footageS);
}
