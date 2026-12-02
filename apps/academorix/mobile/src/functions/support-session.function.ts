/*
 * Support access on mobile (spec 046) — the pure parts, unit-tested in `support-session.test.ts`.
 *
 * An Impersonation Session reaches the app only through the operator-signed deep link
 * `academorix://support/enter#token=…` (criterion 3.8; the query form is the older one). The token is pinned in memory on the API
 * client (`api.setToken`) — never written to SecureStore, never logged — so it is gone when the
 * app restarts. Once the grant is revoked or expires, the next request answers `unauthenticated`
 * "support access ended" (2.5); `src/functions/query.function.ts` reports that here and the session drops the token.
 */

/** The server's message for an ended Impersonation Session (`services/platform/service-kit/support-access.ts`). */
export const SUPPORT_SESSION_ENDED = "support access ended";

/** True for the error an ended (revoked / expired / exited) Impersonation Session answers with. */
export function isSupportSessionEnded(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const { code, message } = e as { code?: unknown; message?: unknown };
  return (
    code === "unauthenticated" &&
    typeof message === "string" &&
    message.toLowerCase().includes(SUPPORT_SESSION_ENDED)
  );
}

/**
 * The token from the deep link's `token` query value: trimmed, non-empty, without whitespace or
 * control characters, at most 4 KB. Anything else is refused before it reaches the API client.
 */
export function supportTokenFrom(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return null;
  const token = value.trim();
  // Visible ASCII only: no whitespace, control characters or anything a URL would not carry.
  if (!token || token.length > 4096 || !/^[!-~]+$/.test(token)) return null;
  return token;
}

/**
 * ACA-2989: the link the operator console opens on the phone carries its token in the FRAGMENT,
 * `academorix://support/enter#token=…` (audit row 14; the builder reads the server flag
 * `identity.appLinksInFragment`, OFF in production until the app release that reads the fragment is
 * live). A fragment never reaches a server, a log or a referrer. The older query form
 * `academorix://support/enter?token=…` is still read for operator builds from before the move.
 */
const SUPPORT_ENTER_FRAGMENT = /^academorix:\/\/support\/enter\/?(?:\?[^#]*)?#(.*)$/i;

/** A token handed over by a link stays in memory this long (ms); the screen reads it and clears it at once. */
const HELD_TOKEN_TTL_MS = 60_000;

let held: { token: string; at: number } | null = null;

/** Keeps a token read from a link in memory only, for the support-entry screen to read and clear. */
export function holdSupportToken(token: string, now: number = Date.now()): void {
  held = { token, at: now };
}

/** The held token, or null when none or past its short life. Reading does not remove it (a re-render is safe). */
export function peekSupportToken(now: number = Date.now()): string | null {
  return held && now - held.at <= HELD_TOKEN_TTL_MS ? held.token : null;
}

/** Drops the held token: the screen calls it as soon as it has read it. */
export function clearSupportToken(): void {
  held = null;
}

/**
 * `academorix://support/enter#token=…` → the in-app route `/support/enter` (no param): the token
 * is read out of the fragment, validated (`supportTokenFrom`) and held in memory, so it appears in
 * no path, query, history entry, analytics event or error breadcrumb. A fragment without a usable
 * token still opens the route (it shows "this link is not valid"). Any other path → null.
 */
export function supportEnterPathOf(path: string): string | null {
  const m = SUPPORT_ENTER_FRAGMENT.exec(path);
  if (!m) return null;
  const pair = /(?:^|&)token=([^&]*)/.exec(m[1] ?? "");
  let value: string | undefined;
  try {
    value = pair ? decodeURIComponent(pair[1] ?? "") : undefined;
  } catch {
    value = undefined;
  }
  const token = supportTokenFrom(value);
  if (token) holdSupportToken(token);
  return "/support/enter";
}

/**
 * The banner's countdown to the grant's expiry: `H:MM:SS` from an hour up, `M:SS` below, `0:00`
 * once it has passed. Digits are formatted by the caller's locale formatter.
 */
export function countdownParts(
  expiresAt: string,
  now: number,
): { h: number; m: number; s: number } {
  const ms = Math.max(0, new Date(expiresAt).getTime() - now);
  const total = Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
  return { h: Math.floor(total / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}

export function formatCountdown(
  expiresAt: string,
  now: number,
  num: (n: number, o?: Intl.NumberFormatOptions) => string = (n, o) =>
    n.toLocaleString("en", { useGrouping: false, ...o }),
): string {
  const { h, m, s } = countdownParts(expiresAt, now);
  const two = (n: number) => num(n, { minimumIntegerDigits: 2, useGrouping: false });
  return h > 0 ? `${num(h)}:${two(m)}:${two(s)}` : `${num(m)}:${two(s)}`;
}

// --- "the session ended" signal ----------------------------------------------------------------

type Listener = () => void;
const listeners = new Set<Listener>();

/** Subscribe to "the server says the support session ended"; returns the unsubscribe. */
export function onSupportSessionEnded(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called by the query / mutation caches for every failed request. */
export function reportRequestError(e: unknown): void {
  if (!isSupportSessionEnded(e)) return;
  // A copy: a listener may unsubscribe while the others run.
  for (const l of Array.from(listeners)) l();
}
