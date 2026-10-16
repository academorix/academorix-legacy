/*
 * Workspace hint from the URL: `<slug>.<apex>`, or `?workspace=<slug>` in dev.
 *
 * A HINT only — it pre-brands the sign-in page and preselects that academy. The active
 * tenant always comes from the session after a membership check (identity's
 * `switchTenant`), never from the host: someone on `elite.console.academorix.com` who isn't
 * a member of Elite simply can't pick it.
 *
 * The apex (TASKLIST 3.6, recommended option): workspaces live under the console's own host —
 * `<slug>.console.academorix.com` (staging: `<slug>.staging.console.academorix.com`), one
 * wildcard certificate, no cookie sharing with the marketing site. `VITE_CONSOLE_APEX`
 * overrides it per build (e.g. `academorix.app` if the owner picks the separate domain).
 */

const DEFAULT_APEX: Record<string, string> = {
  production: "console.academorix.com",
  staging: "staging.console.academorix.com",
  development: "console.academorix.com",
};

const ENV = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

/** The apex the console is served from; any single label in front of it is a workspace. */
export const CONSOLE_APEX: string = (
  (ENV.VITE_CONSOLE_APEX as string | undefined) ||
  DEFAULT_APEX[(ENV.VITE_APP_ENV as string | undefined) ?? "development"] ||
  DEFAULT_APEX.development!
).toLowerCase();

/** The workspace address for a slug (`elite.console.academorix.com`). */
export const workspaceHost = (slug: string) => `${slug}.${CONSOLE_APEX}`;

/** Hosts that are the console itself, not a workspace. */
const RESERVED = new Set([
  "www",
  "app",
  "console",
  "staging",
  "api",
  "admin",
  "auth",
  "static",
  "assets",
]);

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isWorkspaceSlug(s: string): boolean {
  return SLUG.test(s) && !RESERVED.has(s);
}

/** The workspace slug hinted by `host` / `search`, or null. */
export function workspaceFromLocation(host: string, search: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (h.endsWith(`.${CONSOLE_APEX}`)) {
    const label = h.slice(0, -(CONSOLE_APEX.length + 1));
    if (!label.includes(".") && isWorkspaceSlug(label)) return label;
  }
  const q = new URLSearchParams(search).get("workspace")?.trim().toLowerCase();
  return q && isWorkspaceSlug(q) ? q : null;
}

/** Hosts that are the console itself or a dev machine, never a custom domain. */
export function isOwnHost(host: string): boolean {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (h === CONSOLE_APEX) return true;
  if (h.endsWith(`.${CONSOLE_APEX}`)) return true;
  if (h === "localhost" || h === "127.0.0.1" || h.endsWith(".localhost")) return true;
  if (h.endsWith(".workers.dev")) return true;
  return false;
}

let primed: string | null = null;

/** Prime the workspace hint from an early lookup (boot). */
export function primeHostWorkspace(slug: string | null): void {
  primed = slug;
}

/** The hint for the current page (browser only), or the primed value. */
export function currentWorkspaceHint(): string | null {
  if (typeof window === "undefined") return primed;
  return workspaceFromLocation(window.location.host, window.location.search) ?? primed;
}

const STORAGE_KEY = "academorix.console.hostWorkspace";

/**
 * Resolve the workspace hint from the host: returns the validated slug for a verified custom
 * domain, else null. Caches the answer in sessionStorage. Never throws; network errors are
 * treated as "no hint".
 */
export async function resolveHostWorkspace(
  host: string,
  search: string,
  fetchImpl: typeof fetch = fetch,
  apiUrl: string,
): Promise<string | null> {
  const fromLocation = workspaceFromLocation(host, search);
  if (fromLocation !== null) return fromLocation;

  if (isOwnHost(host)) return null;

  const h = host.toLowerCase().replace(/:\d+$/, "");

  // Check sessionStorage cache (in browser only).
  if (typeof window !== "undefined") {
    try {
      const cached = window.sessionStorage.getItem(STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as { host: string; slug: string };
        if (parsed.host === h && isWorkspaceSlug(parsed.slug)) return parsed.slug;
      }
    } catch {
      // Storage unavailable or corrupt — ignore.
    }
  }

  // Look up the host via the public tenancy endpoint (timeout 1500 ms).
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);

    const res = await fetchImpl(
      `${apiUrl}/tenancy/workspace-by-host?host=${encodeURIComponent(h)}`,
      {
        signal: controller.signal,
      },
    );

    clearTimeout(timeout);

    if (res.status === 404) return null;
    if (!res.ok) return null;

    const data = (await res.json()) as { slug?: unknown };
    if (typeof data.slug !== "string" || !isWorkspaceSlug(data.slug)) return null;

    const slug = data.slug;

    // Cache the answer in sessionStorage.
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ host: h, slug }));
      } catch {
        // Storage unavailable — ignore.
      }
    }

    return slug;
  } catch {
    return null;
  }
}
