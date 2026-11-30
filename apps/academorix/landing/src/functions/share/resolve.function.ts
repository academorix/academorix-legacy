import { resolveAppEnv, type ShareSnapshot } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import { edgeForwardHeaders } from "../edge-headers.function";

/**
 * Resolves a share token to its public snapshot. Server only (route files and OG images).
 *
 * It calls the development service's public endpoint `GET /public/shares/:token` on the API of
 * this environment — no credentials, nothing but the token leaves this server:
 *
 *   ACADEMORIX_APP_ENV=development (default)   ACADEMORIX_API_URL, or the local Encore API
 *   ACADEMORIX_APP_ENV=staging | production    ACADEMORIX_API_URL (required: without it every
 *                                              token resolves to `null`)
 *
 * Unknown, expired and revoked tokens all resolve to `null`. Answers are cached for a minute,
 * so a revoked link stops showing within that window.
 */
const TOKEN = /^[\w-]{6,128}$/;

export async function resolveShare(token: string): Promise<ShareSnapshot | null> {
  if (!TOKEN.test(token)) return null;
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  if (mode.mode !== "http") return null;
  const origin = mode.baseURL;
  try {
    const res = await fetch(`${origin}/public/shares/${encodeURIComponent(token)}`, {
      headers: await edgeForwardHeaders(),
      // A redirect must never carry the proof header to another host.
      redirect: "manual",
      next: { revalidate: 60, tags: [`share:${token}`] },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { snapshot?: ShareSnapshot | null };
    return body.snapshot ?? null;
  } catch {
    return null;
  }
}
