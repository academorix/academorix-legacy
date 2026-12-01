import { config, tenancy, video_allowance } from "~encore/clients";

import { VIDEO_ALLOWANCE_CARVE_FLAG } from "#lib/carve-flags";

/*
 * The Video Analytics packs the video pool spends from (owner decision 2026-11-12), wherever they
 * live (ACA-2796): services/vision/video-allowance with `carve.video_allowance.enabled` on,
 * tenancy otherwise (its old internal names, which become deprecated aliases once the carve is on).
 * The flag is read per call, so an operator's switch takes effect on the next job. A flag that
 * can't be read counts as off: tenancy still holds every pack until the switch.
 */

/** Call options (`{ authData }` for a cron acting as one academy). */
type CallOptions = Parameters<typeof tenancy.refundVideoTopUp>[1];

async function carved(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: VIDEO_ALLOWANCE_CARVE_FLAG })).on;
  } catch {
    return false;
  }
}

/** Purchased videos left for the academy (the caller's, or the one `opts` acts as). */
export async function packVideosLeft(opts?: CallOptions): Promise<number> {
  return (await carved())
    ? (await video_allowance.videoAllowanceBalance(opts)).remaining
    : (await tenancy.videoTopUpBalanceOf(opts)).remaining;
}

/** Spend `count` pack videos for one job (idempotent per job there). */
export async function spendPackVideos(
  req: { refId: string; count: number },
  opts?: CallOptions,
): Promise<{ spent: number }> {
  return (await carved())
    ? video_allowance.spendVideoAllowance(req, opts)
    : tenancy.spendVideoTopUp(req, opts);
}

/** Give one job's pack videos back to the packs that paid them, once. */
export async function refundPackVideos(
  req: { refId: string },
  opts?: CallOptions,
): Promise<{ refunded: number }> {
  return (await carved())
    ? video_allowance.refundVideoAllowance(req, opts)
    : tenancy.refundVideoTopUp(req, opts);
}
