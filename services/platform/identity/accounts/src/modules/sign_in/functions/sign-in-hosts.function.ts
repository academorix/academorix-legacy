import { workspaceSlugProblem } from "@academorix/domain";
import { ACADEMORIX_AUTH_SERVER } from "@academorix/identity/server";

import { envConfig } from "#lib/env-config";
import { REDIRECT_FIELDS } from "#lib/site-hosts";
import { isLocal } from "../../identity/services/secrets.service";

/*
 * Which hosts may sign in (lead F45, 18 Nov). A trusted origin is either an exact origin (the
 * console, the sign-in host, the ops console, the workers.dev consoles of dev and a preview) or a
 * wildcard entry `https://*.<apex>`. A wildcard no longer means "every host under the apex": it
 * names the ACADEMY hosts only, one label that is a workspace slug anyone could hold (or that
 * slug's `-sandbox` host, ADR 0014 §2). Everything else under the apex (`pitch.`, `360.`, `design.`,
 * `crm.`, any internal or future host) is refused as an Origin and as a return address, in every
 * environment, without having to be listed.
 *
 * Better Auth keeps its own wildcard match for the cookie-session check; the site-origin guard
 * (`site-origin-guard.ts`, every `/auth/*` route and the API's authHandler) and
 * `isTrustedCallbackURL` refuse what this file does not name.
 */

const LOCAL_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:3200", // console dev server (VITE_API_MODE=http)
  "http://localhost:4200", // e2e: console `vite preview` (apps/academorix/journeys)
  "http://localhost:4201", // e2e: console `vite dev` (E2E_CONSOLE_DEV=1)
  "http://localhost:3000",
  "http://localhost:3300", // ops console dev server (apps/academorix/ops, ADR-0015)
  "http://localhost:8081",
];

/**
 * The mobile app's URL scheme (apps/academorix/mobile app.json `scheme`). Trusted only as a magic-link
 * `callbackURL`: Better Auth checks the callback against these origins. The native app sends no
 * `Origin` header, so this never widens the cookie-session CSRF check for a browser.
 */
export const APP_SCHEME_ORIGIN = "academorix://";

/** Origins allowed to use the cookie session and to be a callbackURL (console, workspace hosts). */
export function authTrustedOrigins(): string[] {
  const c = envConfig();
  return trustedOriginsFor(c.trustedOrigins, isLocal(), [c.consoleUrl, c.authUrl, c.opsUrl]);
}

/**
 * The trusted origins of an environment (pure): the static list, that environment's own hosts
 * (env-config `trustedOrigins`: `*.academorix.online` on staging-aws, the exact workers.dev
 * consoles on dev and in a preview; never another environment's), its product hosts named exactly
 * (`app.`, `auth.`, `ops.`: their labels are reserved slugs, so the academy rule below refuses
 * them), the app scheme, and the local dev servers on a local run only.
 */
export function trustedOriginsFor(
  own: readonly string[],
  local: boolean,
  product: readonly string[] = [],
): string[] {
  const listed = [...ACADEMORIX_AUTH_SERVER.trustedOrigins, ...own];
  const out = [
    ...listed,
    // A product host is named only where a trusted wildcard covers it (its label is reserved, so the
    // academy rule refuses it): never a host of another environment, such as the dev console a
    // preview with no number falls back to (lead F45 follow-up 3).
    ...product.filter((o) => o && underWildcard(o, listed)),
    APP_SCHEME_ORIGIN,
    ...(local ? LOCAL_ORIGINS : []),
  ];
  return [...new Set(out)];
}

/**
 * One label under a trusted wildcard that may sign in: a workspace slug anyone could register
 * (format and reserved words: `workspaceSlugProblem`), or such a slug's `-sandbox` host.
 */
export function isAcademyLabel(label: string): boolean {
  if (workspaceSlugProblem(label) === null) return true;
  const base = label.endsWith("-sandbox") ? label.slice(0, -"-sandbox".length) : null;
  return base !== null && workspaceSlugProblem(base) === null;
}

/**
 * True when `url` falls under a wildcard entry of `origins` (`https://*.<apex>`) but is neither an
 * exact trusted origin nor an academy host: a host the wildcard would have let in that may not
 * sign in. False for anything that is not an absolute URL or matches no wildcard (Better Auth
 * refuses those on its own). Both readings count: against a base (a browser's: `//host/…` is that
 * host) and alone (a mail client's or an app link handler's: `https:/host/x` and `https:host/x`
 * name `host`, which a base would hide), so no spelling slips past (lead F45 follow-up 2).
 */
export function isUnlistedSignInUrl(url: string | null | undefined, origins: readonly string[]) {
  if (!url) return false;
  const readings: URL[] = [];
  try {
    // A base that is never a trusted host: a path stays harmless, `//host/…` resolves to its host.
    readings.push(new URL(url, "https://relative.invalid"));
  } catch {
    // not a URL with a base either way
  }
  try {
    readings.push(new URL(url));
  } catch {
    // a relative path: only the base reading applies
  }
  return readings.some((u) => isUnlistedHost(u, origins));
}

/** True when `origin` sits under a wildcard entry (`https://*.<apex>`) of `origins`. */
function underWildcard(origin: string, origins: readonly string[]): boolean {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  return origins.some((o) => {
    const star = o.indexOf("://*.");
    return (
      star >= 0 && u.protocol === `${o.slice(0, star)}:` && u.hostname.endsWith(o.slice(star + 4))
    );
  });
}

function isUnlistedHost(u: URL, origins: readonly string[]): boolean {
  if (origins.includes(u.origin)) return false;
  // `host.academorix.com.` (a trailing dot) is the same host to DNS but matches no entry as
  // written: refused here when it falls under a trusted wildcard, not left to Better Auth.
  const bare = u.hostname.replace(/\.+$/, "");
  if (bare !== u.hostname)
    return origins.some((o) => {
      const star = o.indexOf("://*.");
      return star >= 0 && bare.endsWith(o.slice(star + 4));
    });
  for (const o of origins) {
    const star = o.indexOf("://*.");
    if (star < 0) continue;
    const scheme = o.slice(0, star);
    const suffix = o.slice(star + 4); // ".academorix.com"
    if (u.protocol !== `${scheme}:` || !u.hostname.endsWith(suffix)) continue;
    const label = u.hostname.slice(0, -suffix.length);
    if (!label.includes(".") && !u.port && isAcademyLabel(label)) return false;
  }
  // Under some wildcard and accepted by none of them: refused.
  return origins.some((o) => {
    const star = o.indexOf("://*.");
    return (
      star >= 0 && u.protocol === `${o.slice(0, star)}:` && u.hostname.endsWith(o.slice(star + 4))
    );
  });
}

/** The first redirect field (body or query, any depth) that names an unlisted host, or null. */
export function unlistedRedirectIn(
  fields: unknown,
  origins: readonly string[],
  depth = 0,
): string | null {
  if (!fields || typeof fields !== "object" || depth > 8) return null;
  for (const [key, v] of Object.entries(fields as Record<string, unknown>)) {
    if (typeof v === "string") {
      if (REDIRECT_FIELDS.has(key) && isUnlistedSignInUrl(v, origins)) return v;
    } else if (v && typeof v === "object") {
      const inner = unlistedRedirectIn(v, origins, depth + 1);
      if (inner) return inner;
    }
  }
  return null;
}
