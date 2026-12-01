import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { VIDEO_ALLOWANCE_CARVE_FLAG } from "#lib/carve-flags";

/*
 * The Video Analytics packs' carve to services/vision/video-allowance (ACA-2796), tenancy's side.
 * `carve.video_allowance.enabled` is a global capability flag, off everywhere: off → tenancy
 * serves the packs from its own tables, exactly as before; on → billing grants and reads there,
 * and tenancy's old internal names (`/internal/tenancy/video-top-up/*`) forward there for one
 * release, each use logged as deprecated so the last caller can be found before they go.
 */

/** Whether the packs run in video-allowance. A flag that can't be read counts as off. */
export async function videoAllowanceCarved(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: VIDEO_ALLOWANCE_CARVE_FLAG })).on;
  } catch {
    return false;
  }
}

/** Old name → new name, for the deprecation log. */
export interface VideoAllowanceAlias {
  alias: "tenancy.videoTopUpBalanceOf" | "tenancy.spendVideoTopUp" | "tenancy.refundVideoTopUp";
  target:
    | "video-allowance.videoAllowanceBalance"
    | "video-allowance.spendVideoAllowance"
    | "video-allowance.refundVideoAllowance";
}

/** One use of an old name while the carve is on (ids only; never a tenant's data). */
export function logDeprecatedAlias(a: VideoAllowanceAlias): void {
  warn("deprecated endpoint alias used (ACA-2796); call the new name", {
    alias: a.alias,
    target: a.target,
    removal: "the release after carve.video_allowance.enabled is on in production",
  });
}
