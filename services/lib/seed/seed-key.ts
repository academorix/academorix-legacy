import { createHash, timingSafeEqual } from "node:crypto";

/** Constant-time comparison of a presented `X-Seed-Key` with the configured one (both hashed first). */
export function seedKeyMatches(
  presented: string | undefined,
  expected: string | undefined,
): boolean {
  if (!presented || !expected) return false;
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
