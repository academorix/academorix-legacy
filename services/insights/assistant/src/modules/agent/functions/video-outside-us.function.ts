import { isDataRegionId } from "@academorix/domain";

/*
 * The data-region rule for the Claude steps over match video ("Ask about this match", tool
 * `video_match_events`, flag `ai.video.ask`; the video summaries, `ai.video.summaries`), pure so one
 * table test proves it and every caller reads the same answer. CTO decision 26 Nov 2026 on ACA-1422,
 * from the owner's 17 Nov exception:
 *
 * - A US-region academy: the flags alone decide (the model step runs where the academy lives).
 * - Any other region in the registry (`uae`, `ksa`, `bhr`): only while the academy's own setting
 *   `ai.video.ask.outsideUs` is on, which an owner or admin turns on in Settings → AI after reading
 *   the words (platform/ai, off by default). Video summaries wait behind the same setting.
 * - An unknown or unreadable region: always refused, fail closed.
 *
 * Per-child guardian consent (the AI yes and the Video analysis yes) applies to every child on top
 * of this, wherever the academy is: a child without it is never named or measured.
 */

/** The data region whose academies need no setting: the model step runs where they live. */
export const VIDEO_AI_HOME_REGION = "us";

/** `us` is the home region, a registry region needs the setting, anything else is refused. */
export type VideoAiRegionKind = "home" | "registry" | "unknown";

/** Why a region was allowed or refused, for tests and for logs that carry no person. */
export type VideoAiRegionReason = "home" | "setting_on" | "setting_off" | "unknown_region";

/** Sorts a data region word (as tenancy answers it) into home, registry or unknown. */
export function videoAiRegionKind(region: string | null | undefined): VideoAiRegionKind {
  if (region === VIDEO_AI_HOME_REGION) return "home";
  return isDataRegionId(region) ? "registry" : "unknown";
}

/** Whether a Claude step over match video may run for this region, with the reason. */
export function videoAiRegionVerdict(
  region: string | null | undefined,
  outsideUsOn: boolean,
): { allowed: boolean; reason: VideoAiRegionReason } {
  const kind = videoAiRegionKind(region);
  if (kind === "home") return { allowed: true, reason: "home" };
  if (kind === "unknown") return { allowed: false, reason: "unknown_region" };
  return outsideUsOn
    ? { allowed: true, reason: "setting_on" }
    : { allowed: false, reason: "setting_off" };
}
