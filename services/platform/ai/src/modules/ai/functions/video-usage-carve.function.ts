import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { VIDEO_USAGE_CARVE_FLAG } from "#lib/carve-flags";

/*
 * The Video Analytics usage ledger's carve to services/vision/video-allowance (ACA-2797), ai's
 * side. `carve.ai_video_usage.enabled` is a global capability flag, off everywhere: off → ai
 * reserves, settles and releases in `ai_video_usage` exactly as before; on → ai's old internal
 * names (`/internal/ai/video/*`) forward to `video-allowance.*Usage` for one release, each use
 * logged as deprecated so the last caller can be found before they go, and `GET /ai/allowances`
 * reads its video meter there.
 */

/** Whether the ledger runs in video-allowance. A flag that can't be read counts as off. */
export async function videoUsageCarved(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: VIDEO_USAGE_CARVE_FLAG })).on;
  } catch {
    return false;
  }
}

/** Old name → new name, for the deprecation log. */
export interface VideoUsageAlias {
  alias: "ai.reserveVideo" | "ai.settleVideo" | "ai.releaseVideo" | "ai.aiVideoFootageOperator";
  target:
    | "video-allowance.reserveVideoUsage"
    | "video-allowance.settleVideoUsage"
    | "video-allowance.releaseVideoUsage"
    | "video-allowance.videoUsageFootageOperator";
}

/** One use of an old name while the carve is on (names only; never a tenant's data). */
export function logDeprecatedUsageAlias(a: VideoUsageAlias): void {
  warn("deprecated endpoint alias used (ACA-2797); call the new name", {
    alias: a.alias,
    target: a.target,
    removal: "the release after carve.ai_video_usage.enabled is on in production",
  });
}
