import { config } from "~encore/clients";

import { VIDEO_ALLOWANCE_CARVE_FLAG, VIDEO_USAGE_CARVE_FLAG } from "#lib/carve-flags";

/**
 * Whether the video allowance runs here (`carve.video_allowance.enabled`, ACA-2796): a global
 * capability flag, off everywhere by default. A flag that can't be read counts as off, so a
 * config outage never sends an academy's packs to a database that doesn't hold them yet.
 */
export async function videoAllowanceCarved(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: VIDEO_ALLOWANCE_CARVE_FLAG })).on;
  } catch {
    return false;
  }
}

/**
 * Whether the Video Analytics usage ledger (reserve / settle / release, ACA-2797) runs here
 * (`carve.ai_video_usage.enabled`): global, off everywhere by default, switched on its own so the
 * packs and the ledger can move one at a time. Unreadable counts as off, as above.
 */
export async function videoUsageCarved(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: VIDEO_USAGE_CARVE_FLAG })).on;
  } catch {
    return false;
  }
}
