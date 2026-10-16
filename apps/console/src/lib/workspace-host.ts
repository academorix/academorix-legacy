/*
 * Workspace hint from the URL: `<slug>.<apex>`, or `?workspace=<slug>` in dev.
 *
 * A HINT only — it pre-brands the sign-in page and preselects that academy. The active
 * tenant always comes from the session after a membership check (identity's
 * `switchTenant`), never from the host: someone on `elite.console.academorix.com` who isn't
 * a member of Elite simply can't pick it.
 *
 * The apex (see `console-hosts.ts`): workspaces live under the console's own host. It comes from
 * the build env (`VITE_CONSOLE_APEX`, else the per-environment default); the desktop build sets
 * it from the same value, so a deep link `https://<slug>.<apex>/…` and the web console agree.
 * In the desktop webview the page host is `tauri.localhost`, so there the hint comes from a
 * deep link (`workspaceFromConsoleUrl`), not from `window.location`.
 */

import {
  isWorkspaceSlug,
  resolveConsoleApex,
  workspaceFromHost,
  workspaceFromUrl,
} from "./console-hosts";

/** The apex the console is served from; any single label in front of it is a workspace. */
export const CONSOLE_APEX: string = resolveConsoleApex(
  import.meta.env.VITE_APP_ENV as string | undefined,
  import.meta.env.VITE_CONSOLE_APEX as string | undefined,
);

/** The workspace address for a slug (`elite.console.academorix.com`). */
export const workspaceHost = (slug: string) => `${slug}.${CONSOLE_APEX}`;

export { isWorkspaceSlug };

/** The workspace slug hinted by `host` / `search`, or null. */
export function workspaceFromLocation(host: string, search: string): string | null {
  const fromHost = workspaceFromHost(host, CONSOLE_APEX);
  if (fromHost) return fromHost;
  const q = new URLSearchParams(search).get("workspace")?.trim().toLowerCase();
  return q && isWorkspaceSlug(q) ? q : null;
}

/** The hint for the current page (browser only). */
export function currentWorkspaceHint(): string | null {
  if (typeof window === "undefined") return null;
  return workspaceFromLocation(window.location.host, window.location.search);
}

/** The workspace of a console link (`https://<slug>.<apex>/…`), e.g. a desktop deep link. */
export const workspaceFromConsoleUrl = (url: string) => workspaceFromUrl(url, CONSOLE_APEX);
