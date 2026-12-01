import type { AiSettings, UpdateAiSettingsInput } from "@academorix/api";
import { VIDEO_OUTSIDE_US_WORDING_VERSION } from "@academorix/domain";

/*
 * Settings → AI, "Match video AI outside the US" (ACA-2499, from the CTO decision of 26 Nov on
 * ACA-1422): the rules of the switch, pure so the tests read them. The server decides everything:
 * whether it is on (`videoOutsideUs.on`, the switch AND the current words accepted), which words
 * are current (`wordingVersion`) and who may change it (`canManage`). The page never recomputes
 * any of it. What it accepts is the words its own build shows (`setting.ai.video.ask.outsideUs
 * .description`), so it sends its build's `VIDEO_OUTSIDE_US_WORDING_VERSION` (@academorix/domain,
 * the constant the server checks), never the server's: a console still showing older words (rolled
 * out apart, or a tab open since before a deploy) offers a reload instead of Accept, and the server
 * refuses its acceptance (`ai_video_wording_required`) if one is sent anyway.
 */

export type VideoOutsideUs = AiSettings["videoOutsideUs"];

/** on · off · outdated (switched on, but older words accepted: paused until the new ones are). */
export type VideoOutsideUsState = "on" | "off" | "outdated";

export function videoOutsideUsState(v: VideoOutsideUs): VideoOutsideUsState {
  if (v.on) return "on";
  return v.wordingOutdated ? "outdated" : "off";
}

/**
 * Whether this reader may turn it on: the server's `canManage`, and the server's current words are
 * the ones this build shows (an older server names none, so nothing can be accepted until it does).
 */
export function canTurnOnVideoOutsideUs(s: AiSettings): boolean {
  return s.canManage && s.videoOutsideUs.wordingVersion === VIDEO_OUTSIDE_US_WORDING_VERSION;
}

/**
 * A manager, while it is not on, whose page shows other words than the server's current ones:
 * the reload note takes the place of Accept, because accepting here would record words the
 * reader never saw. An older server (no version named) is not a reload case: nothing to accept.
 */
export function videoWordsNeedReload(s: AiSettings): boolean {
  const named = s.videoOutsideUs.wordingVersion;
  return (
    s.canManage &&
    !s.videoOutsideUs.on &&
    named !== "" &&
    named !== VIDEO_OUTSIDE_US_WORDING_VERSION
  );
}

/**
 * What a press on the switch does. Turning on always opens the words first (the server refuses
 * a switch-on without them); turning off is reversible, so it saves at once without a dialog
 * (ui.md "Confirming": free or reversible needs no confirmation).
 */
export type VideoOutsideUsAction = "open_words" | "save_off" | "none";

export function videoOutsideUsAction(s: AiSettings, next: boolean): VideoOutsideUsAction {
  if (!s.canManage) return "none";
  if (next) return canTurnOnVideoOutsideUs(s) && !s.videoOutsideUs.on ? "open_words" : "none";
  return s.videoOutsideUs.on ? "save_off" : "none";
}

export type UpdateAiSettingsBody = Omit<UpdateAiSettingsInput, "idempotencyKey">;

/**
 * The PUT /ai/settings body for this switch alone. The endpoint needs the AI switch and the
 * monthly limit on every save, so both are sent as the server holds them now (the limit field's
 * unsaved draft is never saved by this switch); no provider is sent, so the stored choice is kept.
 * While AI is paused for an outdated notice the server reads it as off, so this sends off: AI stays
 * paused and still needs the new notice to come back on. Turning on carries the version of the
 * words this build shows (never the server's); turning off carries none.
 */
export function videoOutsideUsBody(s: AiSettings, on: boolean): UpdateAiSettingsBody {
  return {
    enabled: s.enabled,
    monthlyCap: s.monthlyCap,
    videoOutsideUs: on,
    ...(on ? { acceptedVideoWording: VIDEO_OUTSIDE_US_WORDING_VERSION } : {}),
  };
}
