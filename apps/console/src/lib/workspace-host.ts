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

/** The apex the console is served from; any single label in front of it is a workspace. */
export const CONSOLE_APEX: string = (
  (import.meta.env.VITE_CONSOLE_APEX as string | undefined) ||
  DEFAULT_APEX[(import.meta.env.VITE_APP_ENV as string | undefined) ?? "development"] ||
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

/**
 * The academy custom domain this page is served from (`portal.elitefc.ae`), or null on our own
 * hosts, localhost and IPs. A branding HINT only (row 15.23): config resolves it to an academy
 * only when it is a verified custom domain.
 */
export function customDomainFromHost(host: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.startsWith("[")) return null;
  if (h === CONSOLE_APEX || h.endsWith(`.${CONSOLE_APEX}`)) return null;
  if (OWN_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`))) return null;
  return h;
}

/** Our registrable domains (any environment): never a custom domain. */
const OWN_SUFFIXES = ["academorix.com", "academorix.app", "academorix.dev", "localhost", "test"];

/** The custom-domain hint for the current page (browser only). */
export function currentCustomDomainHint(): string | null {
  if (typeof window === "undefined") return null;
  return customDomainFromHost(window.location.host);
}

/** The hint for the current page (browser only). */
export function currentWorkspaceHint(): string | null {
  if (typeof window === "undefined") return null;
  return workspaceFromLocation(window.location.host, window.location.search);
}
