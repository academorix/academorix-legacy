import { workspaceSlugProblem } from "@academorix/domain";

import { afterSignInOrigin, authHost } from "../../worker/hosts";

/*
 * Workspace hint from the URL: `<slug>.<apex>`, `?workspace=<slug>` in dev, or a verified
 * custom domain the academy connected (Settings → Domains).
 *
 * A HINT only — it pre-brands the sign-in page and preselects that academy. The active
 * tenant always comes from the session after a membership check (identity's
 * `switchTenant`), never from the host: someone on `elite.academorix.com` who isn't a member
 * of Elite simply can't pick it.
 *
 * The apex (ADR 0014 §1–3): one label under the registrable domain — `<slug>.academorix.com` —
 * so the free `*.academorix.com` certificate covers it. Staging gets no tenant hosts until it
 * has its own domain (`academorix.dev`); it uses `?workspace=`. `VITE_CONSOLE_APEX` overrides
 * the apex per build.
 */

const DEFAULT_APEX: Record<string, string> = {
  production: "academorix.com",
  staging: "",
  development: "academorix.com",
};

/** The apex workspaces live under; "" = this environment offers no workspace hosts. */
export const CONSOLE_APEX: string = (
  (import.meta.env?.VITE_CONSOLE_APEX as string | undefined) ||
  // `??`, not `||`: staging's "" means "no workspace hosts", not "use the default".
  (DEFAULT_APEX[(import.meta.env?.VITE_APP_ENV as string | undefined) ?? "development"] ??
    DEFAULT_APEX.development!)
).toLowerCase();

/** The workspace address for a slug (`elite.academorix.com`), or null without workspace hosts. */
export const workspaceHost = (slug: string): string | null =>
  CONSOLE_APEX ? `${slug}.${CONSOLE_APEX}` : null;

/**
 * The address an academy is reached at, from sign-up on: its workspace host where this
 * environment has one, else this console with `?workspace=<slug>` (staging until it has its own
 * domain, ADR 0014 §3). `label` drops the scheme for display.
 */
export function workspaceAddress(
  slug: string,
  origin: string = typeof window === "undefined" ? "" : window.location.origin,
  apex: string = CONSOLE_APEX,
): { url: string; label: string } {
  const url = apex ? `https://${slug}.${apex}` : `${origin}/?workspace=${slug}`;
  return { url, label: url.replace(/^https?:\/\//, "") };
}

/** Same rules as sign-up: format plus the reserved list (`www`, `app`, `auth`, `ops` …). */
export function isWorkspaceSlug(s: string): boolean {
  return workspaceSlugProblem(s) === null;
}

/** Hosts that are ours (or local), never an academy's custom domain. */
const PLATFORM_SUFFIXES = [
  "academorix.com",
  "academorix.app",
  "academorix.dev",
  "workers.dev",
  "localhost",
];

/** The workspace slug named by the host itself (`kouta.<apex>`), or null. */
export function workspaceFromHost(host: string, apex: string = CONSOLE_APEX): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (!apex || !h.endsWith(`.${apex}`)) return null;
  const label = h.slice(0, -(apex.length + 1));
  return !label.includes(".") && isWorkspaceSlug(label) ? label : null;
}

/** The workspace slug hinted by `host` / `search`, or null. */
export function workspaceFromLocation(
  host: string,
  search: string,
  apex: string = CONSOLE_APEX,
): string | null {
  const fromHost = workspaceFromHost(host, apex);
  if (fromHost) return fromHost;
  const q = new URLSearchParams(search).get("workspace")?.trim().toLowerCase();
  return q && isWorkspaceSlug(q) ? q : null;
}

/** The page's host when it is a custom domain (the server checks it is verified), else null. */
export function customDomainFromLocation(host: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.startsWith("[")) return null;
  if ([...PLATFORM_SUFFIXES, CONSOLE_APEX].some((s) => s && (h === s || h.endsWith(`.${s}`))))
    return null;
  return h;
}

/** The hint for the current page (browser only). */
export function currentWorkspaceHint(): string | null {
  if (typeof window === "undefined") return null;
  return workspaceFromLocation(window.location.host, window.location.search);
}

/**
 * Where a finished sign-in continues (ADR 0014 §1): on the sign-in host it is the academy host
 * the person came from (`?workspace=`, already a validated slug) or `app.`; elsewhere null —
 * stay on this host. `next` is a same-origin path (`safeNext`).
 */
export function afterSignInUrl(
  next: string,
  host = currentHost(),
  apex: string = CONSOLE_APEX,
): string | null {
  if (!apex || host !== authHost(apex)) return null;
  return `${afterSignInOrigin(currentWorkspaceHint(), apex)}${next}`;
}

const currentHost = () =>
  typeof window === "undefined" ? "" : window.location.hostname.toLowerCase();

/** The custom-domain hint for the current page (browser only). */
export function currentCustomDomainHint(): string | null {
  if (typeof window === "undefined") return null;
  return customDomainFromLocation(window.location.host);
}
