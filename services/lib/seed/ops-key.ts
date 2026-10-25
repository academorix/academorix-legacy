import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time check of a presented `X-Seed-Key` against this environment's `SeedKey` (both
 * hashed first). A missing or too-short configured key matches nothing. Used by the QA ops
 * endpoints (notifications `GET /ops/outbox`, identity `POST /ops/qa-operator`).
 */
export function opsKeyMatches(
  presented: string | undefined,
  expected: string | undefined,
): boolean {
  if (!presented || !expected || expected.length < 24) return false;
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
