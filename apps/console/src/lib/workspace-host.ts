/*
 * Workspace hint from the URL: `<slug>.academorix.app`, or `?workspace=<slug>` in dev.
 *
 * A HINT only — it pre-brands the sign-in page and preselects that academy. The active
 * tenant always comes from the session after a membership check (identity's
 * `switchTenant`), never from the host: someone on `elite.academorix.app` who isn't a
 * member of Elite simply can't pick it.
 */

/** The apex the console is served from; any single label in front of it is a workspace. */
export const CONSOLE_APEX = "academorix.app";

/** Hosts that are the console itself, not a workspace. */
const RESERVED = new Set(["www", "app", "console", "api", "admin", "auth", "static", "assets"]);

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

/** The hint for the current page (browser only). */
export function currentWorkspaceHint(): string | null {
  if (typeof window === "undefined") return null;
  return workspaceFromLocation(window.location.host, window.location.search);
}
