import type { AiSettings, UpdateAiSettingsInput } from "@academorix/api";

/*
 * Settings → AI, "Match video AI outside the US" (ACA-2499, from the CTO decision of 26 Nov on
 * ACA-1422): the rules of the switch, pure so the tests read them. The server decides everything:
 * whether it is on (`videoOutsideUs.on`, the switch AND the current words accepted), which words
 * are current (`wordingVersion`) and who may change it (`canManage`). The page never recomputes
 * any of it and never sends a words version of its own: it sends back the one the server named.
 */

export type VideoOutsideUs = AiSettings["videoOutsideUs"];

/** on · off · outdated (switched on, but older words accepted: paused until the new ones are). */
export type VideoOutsideUsState = "on" | "off" | "outdated";

export function videoOutsideUsState(v: VideoOutsideUs): VideoOutsideUsState {
  if (v.on) return "on";
  return v.wordingOutdated ? "outdated" : "off";
}

/**
 * Whether this reader may turn it on: the server's `canManage`, and a words version to accept
 * (an older server names none, so nothing can be accepted until it does).
 */
export function canTurnOnVideoOutsideUs(s: AiSettings): boolean {
  return s.canManage && s.videoOutsideUs.wordingVersion !== "";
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
 * paused and still needs the new notice to come back on. Turning on carries the words version the
 * server named; turning off carries none.
 */
export function videoOutsideUsBody(s: AiSettings, on: boolean): UpdateAiSettingsBody {
  return {
    enabled: s.enabled,
    monthlyCap: s.monthlyCap,
    videoOutsideUs: on,
    ...(on ? { acceptedVideoWording: s.videoOutsideUs.wordingVersion } : {}),
  };
}
