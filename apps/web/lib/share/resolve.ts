import type { ShareSnapshot } from "@academorix/api";

/**
 * Resolves a share token to its public snapshot. Server only (route files and OG images).
 *
 * With `ACADEMORIX_API_URL` set (the Encore origin), it calls the development service's
 * public endpoint `GET /public/shares/:token` — no credentials, nothing but the token leaves
 * this server. Without it (local dev, previews), the fixture adapter answers, so the demo
 * tokens (`demo-card`, `demo-award`, `demo-goal`, `demo-match`, `demo-card-ar`) render.
 *
 * In staging / production (`ACADEMORIX_APP_ENV`) the fixture fallback is off: a missing origin
 * resolves every token to `null` — demo cards never appear on a real site.
 *
 * Unknown, expired and revoked tokens all resolve to `null`. Answers are cached for a minute,
 * so a revoked link stops showing within that window.
 */
const TOKEN = /^[\w-]{6,128}$/;

export async function resolveShare(token: string): Promise<ShareSnapshot | null> {
  if (!TOKEN.test(token)) return null;
  const origin = process.env.ACADEMORIX_API_URL?.replace(/\/$/, "");
  if (!origin) {
    const env = process.env.ACADEMORIX_APP_ENV?.trim().toLowerCase();
    if (env === "production" || env === "prod" || env === "staging" || env === "stage") return null;
    const { createFixtureClient } = await import("@academorix/api/fixtures");
    return createFixtureClient({ latencyMs: 0 }).publicShare(token);
  }
  try {
    const res = await fetch(`${origin}/public/shares/${encodeURIComponent(token)}`, {
      next: { revalidate: 60, tags: [`share:${token}`] },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { snapshot?: ShareSnapshot | null };
    return body.snapshot ?? null;
  } catch {
    return null;
  }
}
