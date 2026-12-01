import { HANDSHAKE_ROTATE_SECONDS, normaliseCode, windowOf } from "../checklist/handshake";

/*
 * DEMO-GRADE PROOFS. Nothing in this file is a security control, and none of it may be reached from a server:
 * it exists so the demo's simulated phone and the fixture adapter can agree with each other.
 *
 *   demoAssertionOf     the "signature" of the demo's simulated passkey: the device id and the challenge in
 *                       the clear, which anyone can write (a real device signs with a key kept in its chip)
 *   handshakeCodeOf     the six digits for a seed and a moment, a keyless mix (no secret, no HMAC), also the
 *                       place code of a visit's academy: anyone who knows the seed or the visit can derive it
 *   handshakeCodeMatches  the same code or the window before it
 *
 * They are NOT exported from `@academorix/oversight-api/checklist` (the shared rules the fixture and
 * `services/oversight` both run) nor from the package's root. They are reached through the one subpath
 * `@academorix/oversight-api/demo-proofs`, by the fixture, the demo's own app files (`src/lib/passkey.ts`,
 * `src/lib/handshake.ts`) and tests; `demo-proofs.guard.test.ts` fails if a shared entry exports them or if
 * anything under `services/` imports this file. The platform's presence proof piece (ask A12) replaces all
 * three with a key-based derivation that lives in the service.
 */

/**
 * The text a production build must not hold (`apps/oversight/oversight/scripts/dist-rules.mjs` looks for it). It is part of what
 * the code is computed from, not a message: a build that keeps `handshakeCodeOf` keeps this text, however it is minified
 * or tree-shaken, and rewording it changes every code (the dist-rules test also fails when it is no longer here).
 */
export const DEMO_PROOF_MARK = "demo-proof:";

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

/** The assertion the demo's simulated passkey signs a challenge with: the device it is, and the challenge (a real device signs with its key). */
export const demoAssertionOf = (challenge: string, deviceId: string): string =>
  `demo-assertion:${deviceId}:${challenge}`;

/** The six digits the phone shows for a seed at a moment. */
export function handshakeCodeOf(
  seed: string,
  atMs: number,
  rotateSeconds = HANDSHAKE_ROTATE_SECONDS,
): string {
  if (!seed) throw new Error(`${DEMO_PROOF_MARK} the handshake code needs a seed`);
  const w = windowOf(atMs, rotateSeconds);
  return String(mix(`${DEMO_PROOF_MARK}${seed}:${w}`) % 1_000_000).padStart(6, "0");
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
