import { sha256Hex } from "./sha256";

/*
 * The id of one step-up window (ACA-862, ACA-2620): `stp_` and the first 32 hex digits of the
 * SHA-256 of the session's handle and the end of the window, as the server answered it (ISO).
 *
 * Two sides make it from the same two values. The device makes it from the session's answer
 * (`device-vault`, `stepUpIdOf`) when the official discards another official's sealed items, and
 * reports it with the audit event; the server makes it again from its own step-up records
 * (`fixture/device-events.ts`) and only then calls the line's reference verified. A new step-up
 * moves the window's end, so each window has its own id, and the handle (which revokes the
 * session) never leaves the device.
 */

/** The shape of a step-up id: `stp_` and 32 lowercase hex digits. */
export const STEP_UP_ID_PATTERN = /^stp_[0-9a-f]{32}$/;

/** The id of the step-up window of a session that ends at `stepUpUntil` (ISO, as answered). */
export function stepUpIdFor(sessionId: string, stepUpUntil: string): string {
  const text = `academorix.oversight.step-up|${sessionId}|${stepUpUntil}`;
  return `stp_${sha256Hex(new TextEncoder().encode(text)).slice(0, 32)}`;
}
