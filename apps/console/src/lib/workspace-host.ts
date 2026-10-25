import { workspaceSlugProblem } from "@academorix/domain";

import { isCustomHost } from "../../worker/custom-host";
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
  const problem = workspaceSlugProblem(s);
  // A hint only: academies provisioned outside sign-up may be shorter than its 4-character
  // minimum (staging's `ace`), so a well-formed 3-character hint is accepted; the server decides (CON-026).
  return problem === null || (problem === "invalid" && /^[a-z][a-z0-9]{2}$/.test(s));
}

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

/**
 * Where a page reached by an old workspace slug moves (ADR 0014 §2: a changed slug keeps leading
 * to the academy for 90 days, and the branding answer carries the new one): the same path on
 * `<current>.<apex>`, or `?workspace=` swapped. Null when the page already uses `current` or
 * names no workspace.
 */
export function movedWorkspaceUrl(
  href: string,
  current: string,
  apex: string = CONSOLE_APEX,
): string | null {
  const url = new URL(href);
  const hinted = workspaceFromLocation(url.host, url.search, apex);
  if (!hinted || hinted === current || !isWorkspaceSlug(current)) return null;
  if (apex && url.hostname.toLowerCase() === `${hinted}.${apex}`)
    url.hostname = `${current}.${apex}`;
  else url.searchParams.set("workspace", current);
  return url.toString();
}

/** The page's host when it is a custom domain (the server checks it is verified), else null. */
export function customDomainFromLocation(host: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (!isCustomHost(h)) return null;
  // A configured base domain (VITE_CONSOLE_APEX) is ours too.
  return CONSOLE_APEX && (h === CONSOLE_APEX || h.endsWith(`.${CONSOLE_APEX}`)) ? null : h;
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
  // The custom-domain hand-off runs on the sign-in host itself (routes/auth-status.tsx).
  if (!apex || host !== authHost(apex) || next.startsWith("/custom-host?")) return null;
  return `${afterSignInOrigin(currentWorkspaceHint(), apex)}${next}`;
}

const currentHost = () =>
  typeof window === "undefined" ? "" : window.location.hostname.toLowerCase();

/** The custom-domain hint for the current page (browser only). */
export function currentCustomDomainHint(): string | null {
  if (typeof window === "undefined") return null;
  return customDomainFromLocation(window.location.host);
}
