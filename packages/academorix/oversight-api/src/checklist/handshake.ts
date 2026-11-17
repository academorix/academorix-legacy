/*
 * The changing code of the handshake (INSPECTION-END-TO-END.md section 4): the inspector's phone holds
 * a seed and shows a six-digit code that changes every `rotateSeconds`; the server derives the same code
 * from the same seed and the time. It works with no signal, and the code is useless a window later.
 *
 * The derivation here is a demonstration grade mix of the seed and the window number (no secret store,
 * no HMAC): the platform's presence proof piece (ask A12) replaces it with an HMAC over the seed. The
 * shape of the code, the window and the tolerance are the contract's.
 */

/** The seconds a code lasts. */
export const HANDSHAKE_ROTATE_SECONDS = 30;

function mix(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

/** The window number a moment falls in. */
export const windowOf = (atMs: number, rotateSeconds = HANDSHAKE_ROTATE_SECONDS): number =>
  Math.floor(atMs / 1000 / rotateSeconds);

/** The six digits the phone shows for a seed at a moment. */
export function handshakeCodeOf(
  seed: string,
  atMs: number,
  rotateSeconds = HANDSHAKE_ROTATE_SECONDS,
): string {
  const w = windowOf(atMs, rotateSeconds);
  return String(mix(`${seed}:${w}`) % 1_000_000).padStart(6, "0");
}

/**
 * Whether a code is the one for this moment or the window before it (a person reads it as it changes).
 * Spaces and a dash between digits do not matter; Arabic-Indic digits are read as Latin ones.
 */
export function handshakeCodeMatches(
  seed: string,
  code: string,
  nowMs: number,
  rotateSeconds = HANDSHAKE_ROTATE_SECONDS,
): boolean {
  const digits = normaliseCode(code);
  if (!/^\d{6}$/.test(digits)) return false;
  return (
    digits === handshakeCodeOf(seed, nowMs, rotateSeconds) ||
    digits === handshakeCodeOf(seed, nowMs - rotateSeconds * 1000, rotateSeconds)
  );
}

/** The digits of a typed code, Latin whatever script they were typed in. */
export function normaliseCode(code: string): string {
  return code
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[\s-]/g, "");
}
