import {
  currentWorkspaceHint as hintFor,
  customDomainFromHost,
  isWorkspaceSlug,
  movedWorkspaceUrl as movedUrl,
  PRODUCTION_WORKSPACE_APEX,
  resolveWorkspaceApex,
  workspaceAddress as addressFor,
  workspaceAddressForms as addressFormsFor,
  workspaceFromHost as fromHostFor,
  workspaceFromLocation as fromLocationFor,
  workspaceHostOf,
} from "@academorix/tenancy/host";

import { afterSignInOrigin, authHost, consoleHost } from "../worker/hosts";

/*
 * Workspace hint from the URL: `<slug>.<apex>`, `?workspace=<slug>` in dev, or a verified
 * custom domain the academy connected (Settings → Domains).
 *
 * The host rules (the slug under the apex, the `?workspace=` hint, a moved slug, the address forms) live in
 * `@academorix/tenancy` since ACA-2653 R1, so the Venue app reads the host the same way; this file binds
 * them to this build's apex and keeps what needs the console Worker's host map: the sign-in host, the
 * hand-off after sign-in and the custom-domain test.
 *
 * A HINT only — it pre-brands the sign-in page and preselects that academy. The active tenant always
 * comes from the session after a membership check (identity's `switchTenant`), never from the host.
 */

/** The apex workspaces live under; "" = this environment offers no workspace hosts. */
export const CONSOLE_APEX: string = resolveWorkspaceApex(import.meta.env);

/**
 * The console's sign-in page on its own host (`https://console.<apex>/sign-in`), or this host's own
 * `/sign-in` where the environment has no workspace hosts.
 */
export const consoleSignInUrl = (apex: string = CONSOLE_APEX): string =>
  apex ? `https://${consoleHost(apex)}/sign-in` : "/sign-in";

/** The workspace address for a slug (`elite.academorix.com`), or null without workspace hosts. */
export const workspaceHost = (slug: string): string | null => workspaceHostOf(slug, CONSOLE_APEX);

const pageOrigin = () => (typeof window === "undefined" ? "" : window.location.origin);

/**
 * The address an academy is reached at, from sign-up on: its workspace host where this
 * environment has one, else this console with `?workspace=<slug>` (dev and previews on
 * workers.dev). `label` drops the scheme for display.
 */
export const workspaceAddress = (
  slug: string,
  origin: string = pageOrigin(),
  apex: string = CONSOLE_APEX,
): { url: string; label: string } => addressFor(slug, apex, origin);

/** The apex production serves workspaces under (`<slug>.academorix.com`). */
export const PRODUCTION_APEX: string = PRODUCTION_WORKSPACE_APEX;

/** ACA-2155: the workspace address in this environment's real form, for Settings. */
export const workspaceAddressForms = (
  slug: string,
  origin: string = pageOrigin(),
  apex: string = CONSOLE_APEX,
): { current: { url: string; label: string }; subdomain: boolean; production: string } =>
  addressFormsFor(slug, apex, origin);

export { isWorkspaceSlug };

/** The workspace slug named by the host itself (`kouta.<apex>`), or null. */
export const workspaceFromHost = (host: string, apex: string = CONSOLE_APEX): string | null =>
  fromHostFor(host, apex);

/** The workspace slug hinted by `host` / `search`, or null. */
export const workspaceFromLocation = (
  host: string,
  search: string,
  apex: string = CONSOLE_APEX,
): string | null => fromLocationFor(host, search, apex);

/** Where a page reached by an old workspace slug moves (ADR 0014 §2), or null. */
export const movedWorkspaceUrl = (
  href: string,
  current: string,
  apex: string = CONSOLE_APEX,
): string | null => movedUrl(href, current, apex);

/** The page's host when it is a custom domain (the server checks it is verified), else null. */
export function customDomainFromLocation(host: string): string | null {
  // The rule is `@academorix/tenancy/host` (ACA-2653 R2), so every product app reads it the same way; a
  // configured base domain (VITE_CONSOLE_APEX) is ours too.
  return customDomainFromHost(host, CONSOLE_APEX);
}

/** The hint for the current page (browser only). */
export const currentWorkspaceHint = (): string | null => hintFor(CONSOLE_APEX);

/**
 * Where a finished sign-in continues (ADR 0014 §1): on the sign-in host it is the academy host
 * the person came from (`?workspace=`, already a validated slug) or `console.`; elsewhere null —
 * stay on this host. `next` is a same-origin path (`safeNext`); `/account` stays on the sign-in host too.
 */
export function afterSignInUrl(
  next: string,
  host = currentHost(),
  apex: string = CONSOLE_APEX,
): string | null {
  // The custom-domain hand-off runs on the sign-in host itself (routes/auth-status.tsx).
  if (!apex || host !== authHost(apex) || next.startsWith("/custom-host?")) return null;
  // The account page (ACA-2852) lives on the sign-in host itself: it belongs to no academy.
  if (next === "/account" || next.startsWith("/account?")) return null;
  return `${afterSignInOrigin(currentWorkspaceHint(), apex)}${next}`;
}

const currentHost = () =>
  typeof window === "undefined" ? "" : window.location.hostname.toLowerCase();

/** The custom-domain hint for the current page (browser only). */
export function currentCustomDomainHint(): string | null {
  if (typeof window === "undefined") return null;
  return customDomainFromLocation(window.location.host);
}

/**
 * ACA-2778: where a session goes when the realm in use asks it to sign in its own way (the server's
 * `me.realmSignIn`, or a refused academy switch): an academy's own realm sign-in
 * (`/sign-in?workspace=<slug>`, the page that offers its single sign-on), else the platform's
 * sign-in, whose email step finds an organization's single sign-on. On the sign-in host where this
 * environment has one. Reuses the existing pages; nothing new is drawn.
 *
 * @param realm - The realm's kind and, for an academy, its slug.
 * @param apex - The apex workspaces live under ("" = none).
 * @returns The sign-in address.
 */
export function realmSignInUrl(
  realm: { kind: string; slug: string | null },
  apex: string = CONSOLE_APEX,
): string {
  const slug =
    realm.kind === "academy" && realm.slug && isWorkspaceSlug(realm.slug) ? realm.slug : null;
  const query = slug ? `?workspace=${slug}` : "";
  return apex ? `https://${authHost(apex)}/sign-in${query}` : `/sign-in${query}`;
}
