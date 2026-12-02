import { workspaceSlugProblem } from "@academorix/domain";

/*
 * Workspace hint from the URL: `<slug>.<apex>`, `?workspace=<slug>` in dev, or a verified custom domain the
 * academy connected (Settings → Domains). Moved from the console's `lib/workspace-host.ts` (ACA-2653 R1) so
 * the console and the Venue app read the same host the same way. Every function takes the apex; the app
 * resolves it once from its build (`resolveWorkspaceApex(import.meta.env)`) and binds it.
 *
 * A HINT only — it pre-brands the sign-in page and preselects that academy. The active tenant always comes
 * from the session after a membership check (identity's `switchTenant`), never from the host: someone on
 * `elite.academorix.com` who isn't a member of Elite simply can't pick it.
 *
 * The apex (ADR 0014 §1–3): one label under the registrable domain — `<slug>.academorix.com` — so the free
 * `*.academorix.com` certificate covers it. Staging has no tenant hosts on its current hosts and uses
 * `?workspace=`; the staging-aws build names its own apex, `academorix.online` (apps/academorix/docs/src/internal/runbooks/review-loop.md).
 * `VITE_CONSOLE_APEX` overrides the apex per build; set but empty means no workspace hosts (dev and previews
 * on workers.dev).
 */

/** The apex production serves workspaces under (`<slug>.academorix.com`). */
export const PRODUCTION_WORKSPACE_APEX = "academorix.com";

const DEFAULT_APEX: Readonly<Record<string, string>> = {
  production: PRODUCTION_WORKSPACE_APEX,
  staging: "",
  development: PRODUCTION_WORKSPACE_APEX,
};

/**
 * The apex workspaces live under; "" = this environment offers no workspace hosts. `env` is the app's Vite
 * `import.meta.env` (read for `VITE_CONSOLE_APEX` and `VITE_APP_ENV`), or nothing under a node test.
 */
export function resolveWorkspaceApex(env: object | undefined): string {
  const read = (key: string): string | undefined => {
    const value: unknown = env ? Reflect.get(env, key) : undefined;
    return typeof value === "string" ? value : undefined;
  };
  // `??`, not `||`: an empty VITE_CONSOLE_APEX (workers.dev builds) means "no workspace hosts".
  const configured = read("VITE_CONSOLE_APEX")?.trim();
  const appEnv = read("VITE_APP_ENV") ?? "development";
  return (configured ?? DEFAULT_APEX[appEnv] ?? PRODUCTION_WORKSPACE_APEX).toLowerCase();
}

/** The workspace address for a slug (`elite.academorix.com`), or null without workspace hosts. */
export const workspaceHostOf = (slug: string, apex: string): string | null =>
  apex ? `${slug}.${apex}` : null;

const originOfPage = () => (typeof window === "undefined" ? "" : window.location.origin);

/**
 * The address an academy is reached at, from sign-up on: its workspace host where this environment has one,
 * else this console with `?workspace=<slug>` (dev and previews on workers.dev). `label` drops the scheme for
 * display.
 */
export function workspaceAddress(
  slug: string,
  apex: string,
  origin: string = originOfPage(),
): { url: string; label: string } {
  const url = apex ? `https://${slug}.${apex}` : `${origin}/?workspace=${slug}`;
  return { url, label: url.replace(/^https?:\/\//, "") };
}

/**
 * ACA-2155: the workspace address in this environment's real form, for Settings. `subdomain` is false where
 * the environment has no workspace hosts (staging needs a two-level wildcard certificate for
 * `<slug>.staging.…`), so the address is this console with `?workspace=`; `production` is the
 * production-style address it stands for (`<slug>.academorix.com`).
 */
export function workspaceAddressForms(
  slug: string,
  apex: string,
  origin: string = originOfPage(),
): { current: { url: string; label: string }; subdomain: boolean; production: string } {
  return {
    current: workspaceAddress(slug, apex, origin),
    subdomain: apex !== "",
    production: `${slug}.${PRODUCTION_WORKSPACE_APEX}`,
  };
}

/** Same rules as sign-up: format plus the reserved list (`www`, `app`, `auth`, `ops` …). */
export function isWorkspaceSlug(s: string): boolean {
  return workspaceSlugProblem(s) === null;
}

/** The workspace slug named by the host itself (`kouta.<apex>`), or null. */
export function workspaceFromHost(host: string, apex: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (!apex || !h.endsWith(`.${apex}`)) return null;
  const label = h.slice(0, -(apex.length + 1));
  return !label.includes(".") && isWorkspaceSlug(label) ? label : null;
}

/** The workspace slug hinted by `host` / `search`, or null. */
export function workspaceFromLocation(host: string, search: string, apex: string): string | null {
  const fromHost = workspaceFromHost(host, apex);
  if (fromHost) return fromHost;
  const q = new URLSearchParams(search).get("workspace")?.trim().toLowerCase();
  return q && isWorkspaceSlug(q) ? q : null;
}

/**
 * Where a page reached by an old workspace slug moves (ADR 0014 §2: a changed slug keeps leading to the
 * academy for 90 days, and the branding answer carries the new one): the same path on `<current>.<apex>`, or
 * `?workspace=` swapped. Null when the page already uses `current` or names no workspace.
 */
export function movedWorkspaceUrl(href: string, current: string, apex: string): string | null {
  const url = new URL(href);
  const hinted = workspaceFromLocation(url.host, url.search, apex);
  if (!hinted || hinted === current || !isWorkspaceSlug(current)) return null;
  if (apex && url.hostname.toLowerCase() === `${hinted}.${apex}`)
    url.hostname = `${current}.${apex}`;
  else url.searchParams.set("workspace", current);
  return url.toString();
}

/** The hint for the current page (browser only). */
export function currentWorkspaceHint(apex: string): string | null {
  if (typeof window === "undefined") return null;
  return workspaceFromLocation(window.location.host, window.location.search, apex);
}
