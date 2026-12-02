/*
 * Pure rules of the principal guard that are unit-tested without Encore (lib/principal-guard.ts
 * mounts them). ACA-2769: the session-rotation rule.
 */

/**
 * Tag for the one endpoint a session marked for token rotation may call (ACA-2769:
 * `POST /identity/me/session/rotate`, identity/session-rotation.ts). A role given or taken marks
 * the member's sessions; until the token is replaced, every other endpoint refuses the old one with
 * `session_rotation_due` and the API client rotates and sends the request again.
 */
export const SESSION_ROTATE_TAG = "session-rotate";

/** The refusal's stable code (packages/academorix/api rotates and retries on it). */
export const SESSION_ROTATION_DUE = "session_rotation_due";

/** Pure rule: a session marked for rotation is refused every endpoint but the rotation. */
export function refusedForSessionRotation(call: {
  due: boolean | undefined;
  tags: readonly string[];
}): boolean {
  return call.due === true && !call.tags.includes(SESSION_ROTATE_TAG);
}
