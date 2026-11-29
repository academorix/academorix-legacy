/*
 * The shared part of the handshake (INSPECTION-END-TO-END.md section 4): the inspector's phone holds a seed
 * and shows a six-digit code that changes every `HANDSHAKE_ROTATE_SECONDS`; the server derives the same code
 * from the same seed and the time. It works with no signal, and the code is useless a window later.
 *
 * What is shared is only the shape: the window length, the window a moment falls in and how a typed code is
 * read. The DERIVATION of the digits is not here: the demo's keyless mix lives in `../fixture/demo-proofs.ts`
 * (never exported from this entry); the platform's presence proof piece (ask A12) puts an HMAC over the seed in
 * the service.
 */

/** The seconds a code lasts. */
export const HANDSHAKE_ROTATE_SECONDS = 30;

/** The window number a moment falls in. */
export const windowOf = (atMs: number, rotateSeconds = HANDSHAKE_ROTATE_SECONDS): number =>
  Math.floor(atMs / 1000 / rotateSeconds);

/** The digits of a typed code, Latin whatever script they were typed in. */
export function normaliseCode(code: string): string {
  return code
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[\s-]/g, "");
}
