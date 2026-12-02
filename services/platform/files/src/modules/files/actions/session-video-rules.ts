// Academorix file contract:
// Purpose: the one rule for where a session's stream recording may be read from when it is filed as a match video: the streaming provider's own signed download address, never another host.
// Boundary: pure (no Encore runtime, no network); plain vitest runs its test.
// Runtime: encore service (files) and vitest
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 9, Cameras 2)

/**
 * Where a camera that streams itself may be read from: the streaming provider's own download address over https
 * (Cloudflare Stream: `https://customer-<code>.cloudflarestream.com/<signed token>/downloads/default.mp4`), and,
 * under `encore test` or on a developer's machine only, an inline `data:video/mp4` body (the fake provider's).
 */
export function streamDownloadAllowed(url: string, env: { type: string; cloud: string }): boolean {
  if (url.startsWith("data:video/mp4;base64,")) return env.type === "test" || env.cloud === "local";
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    (u.port === "" || u.port === "443") &&
    /^customer-[a-z0-9]{3,40}\.cloudflarestream\.com$/.test(u.hostname) &&
    /^\/[A-Za-z0-9._-]{16,4096}\/downloads\/default\.mp4$/.test(u.pathname) &&
    !u.search &&
    !u.hash
  );
}
