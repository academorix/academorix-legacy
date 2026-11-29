import { cleanHostname, hostOfUrl, RESERVED_WORKSPACE_SLUGS } from "@academorix/domain";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { envConfig } from "../../../../../../lib/env-config";
import { hostMap } from "../../../../../../lib/host-map";
import { REDIRECT_FIELDS } from "../../../../../../lib/site-hosts";
import { SITE_CALLBACK_REFUSAL, SITE_ORIGIN_REFUSAL } from "../functions/site-origin-guard";

/*
 * The server confirms a slug is a tenant (ACA-952, PL-2): the positive rule of sign-in.
 *
 * Better Auth trusts origins by wildcard (`https://*.academorix.com`, `https://*.academorix.online`
 * …): any host under the apex passes, including hosts that are never an academy (the mail
 * provider's `send.` and `bounce.`, `preview.`, `staging.`, `turbo.`) and slugs nobody holds.
 * The wildcard says "maybe ours"; this guard says "yes, ours" before such a host may be:
 *
 *   - the `Origin` of a request to `/auth/*` or to sign-up, or
 *   - a return address (`REDIRECT_FIELDS`: `callbackURL`, `redirectTo` …, body or query, any depth).
 *
 * A host only the wildcard admits passes when it is one of this environment's own hosts (console,
 * sign-in, ops, landing, API, the exact trusted origins) or exactly one label under the wildcard
 * that tenancy confirms is held by an active academy or an organization (`workspaceSlugHeld`,
 * its current address or an old one inside the 90-day redirect). A reserved word never asks:
 * it is refused outright. Anything deeper (`a.b.academorix.com`) is refused. Hosts the wildcard
 * does not cover are not this guard's business (Better Auth's exact list decides).
 *
 * A confirmed slug is remembered for a minute (one lookup per academy host, not per request); a
 * miss is never remembered, so an academy made a moment ago signs in on its new host at once.
 * If tenancy can't answer, the host is refused (fail closed) and the person can sign in from the
 * sign-in host itself.
 */

/** The hosts a request names that the positive rule judges. */
export interface WorkspaceHostRules {
  /** Suffixes of the wildcard trusted origins (`academorix.com`, `console.academorix.com` …). */
  wildcardSuffixes: readonly string[];
  /** This environment's own hosts under those suffixes: trusted without a lookup. */
  ownHosts: readonly string[];
}

/** What a host needs before it may be an Origin or a return address. */
export type HostNeed = { kind: "free" } | { kind: "slug"; slug: string } | { kind: "refuse" };

/** A DNS label as a slug can be one; anything else under a wildcard is nobody's. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The rules from a trusted-origin list and the environment's own hosts (pure). */
export function workspaceHostRulesFor(
  origins: readonly string[],
  ownHosts: readonly string[],
): WorkspaceHostRules {
  const wildcardSuffixes: string[] = [];
  const own = new Set<string>();
  for (const o of origins) {
    const star = o.indexOf("://*.");
    if (star >= 0) {
      // After `://*.`: `https://*.academorix.com` → `academorix.com` (a leading dot is no hostname).
      const suffix = cleanHostname(o.slice(star + "://*.".length));
      if (suffix) wildcardSuffixes.push(suffix);
    } else {
      const h = hostOfUrl(o);
      if (h) own.add(h);
    }
  }
  for (const h of ownHosts) {
    const c = cleanHostname(h);
    if (c) own.add(c);
  }
  // Longest first: `a.console.academorix.com` is a slug under `console.academorix.com`.
  wildcardSuffixes.sort((a, b) => b.length - a.length);
  return { wildcardSuffixes: [...new Set(wildcardSuffixes)], ownHosts: [...own] };
}

/** What `host` needs (pure): free (not judged here / ours), a slug lookup, or a refusal. */
export function hostNeed(host: string | null | undefined, rules: WorkspaceHostRules): HostNeed {
  const h = cleanHostname(host);
  if (!h) return { kind: "free" };
  if (rules.ownHosts.includes(h)) return { kind: "free" };
  const suffix = rules.wildcardSuffixes.find((s) => h.endsWith(`.${s}`));
  if (!suffix) return { kind: "free" };
  const label = h.slice(0, -(suffix.length + 1));
  // One label only (ADR 0014 §2), a DNS label, and never a reserved word.
  if (!LABEL.test(label) || RESERVED_WORKSPACE_SLUGS.has(label)) return { kind: "refuse" };
  return { kind: "slug", slug: label };
}

/** A base that is never under a wildcard: lets a relative value parse to a free host. */
const NO_BASE = "https://relative.invalid";

/** The hosts a redirect-style value can take a browser to (read alone and against a base). */
function hostsOf(value: string): string[] {
  const out: string[] = [];
  for (const parse of [() => new URL(value), () => new URL(value, NO_BASE)]) {
    try {
      const u = parse();
      if (u.protocol === "http:" || u.protocol === "https:") out.push(u.hostname);
    } catch {
      // not a URL this way
    }
  }
  return out;
}

/** Every host named by a redirect field (`REDIRECT_FIELDS`) in a body or query, any depth. */
export function redirectHostsIn(fields: unknown, depth = 0): string[] {
  if (!fields || typeof fields !== "object" || depth > 8) return [];
  const out: string[] = [];
  for (const [key, v] of Object.entries(fields as Record<string, unknown>)) {
    if (typeof v === "string") {
      if (REDIRECT_FIELDS.has(key)) out.push(...hostsOf(v));
    } else if (v && typeof v === "object") out.push(...redirectHostsIn(v, depth + 1));
  }
  return out;
}

/** The host of an `Origin` header value; null for `null`, absent or not a URL. */
function originHost(origin: string | null | undefined): string | null {
  if (!origin || origin.trim().toLowerCase() === "null") return null;
  try {
    return new URL(origin.trim()).hostname;
  } catch {
    return null;
  }
}

/** How the guard asks whether a slug is held (tenancy in production; injectable for tests). */
export type SlugHeld = (slug: string) => Promise<boolean>;

/** Whether every host passes the positive rule. */
export async function hostsConfirmed(
  hosts: readonly (string | null)[],
  rules: WorkspaceHostRules,
  held: SlugHeld,
): Promise<boolean> {
  for (const host of hosts) {
    const need = hostNeed(host, rules);
    if (need.kind === "refuse") return false;
    if (need.kind === "slug" && !(await held(need.slug))) return false;
  }
  return true;
}

/** Why a request is refused under the positive rule, or null: its Origin, then its return addresses. */
export async function workspaceHostRefusal(
  input: { origin?: string | null; body?: unknown; query?: unknown },
  rules: WorkspaceHostRules,
  held: SlugHeld,
): Promise<"origin" | "callback" | null> {
  if (!(await hostsConfirmed([originHost(input.origin)], rules, held))) return "origin";
  const redirects = [...redirectHostsIn(input.body), ...redirectHostsIn(input.query)];
  if (!(await hostsConfirmed(redirects, rules, held))) return "callback";
  return null;
}

/* ------------------------------------------------------------------------------ live */

/** This environment's rules: its trusted origins, its own hosts. */
export function liveWorkspaceHostRules(origins: readonly string[]): WorkspaceHostRules {
  const c = envConfig();
  const map = hostMap();
  const own = [
    ...map.platformHosts,
    map.opsHost,
    hostOfUrl(c.consoleUrl),
    hostOfUrl(c.authUrl),
    hostOfUrl(c.opsUrl),
    hostOfUrl(c.siteUrl),
    hostOfUrl(c.apiBaseUrl),
    // The retired `app.` host only redirects to `console.` (ADR 0014 §1); it is still ours.
    map.apex ? `app.${map.apex}` : null,
  ].filter((h): h is string => !!h);
  return workspaceHostRulesFor(origins, own);
}

const CONFIRMED_TTL_MS = 60_000;
const CONFIRMED_MAX = 2_000;
const confirmed = new Map<string, number>();

/** Tenancy's answer, a yes remembered for a minute; any failure is a no (fail closed). */
export const liveSlugHeld: SlugHeld = async (slug) => {
  const now = Date.now();
  const until = confirmed.get(slug);
  if (until !== undefined && until > now) return true;
  try {
    const { held } = await tenancy.workspaceSlugHeld({ slug });
    if (held) {
      if (confirmed.size >= CONFIRMED_MAX) confirmed.clear();
      confirmed.set(slug, now + CONFIRMED_TTL_MS);
    } else confirmed.delete(slug);
    return held;
  } catch (e) {
    warn("identity: workspace slug not confirmed", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return false;
  }
};

/** Whether `url` passes the positive rule (sign-up's own endpoints, outside Better Auth). */
export async function urlConfirmed(url: string, origins: readonly string[]): Promise<boolean> {
  return hostsConfirmed(hostsOf(url), liveWorkspaceHostRules(origins), liveSlugHeld);
}

/** Better Auth plugin: every route refuses an Origin or a return address no academy answers to. */
export function workspaceHostGuardPlugin(origins: () => readonly string[]): BetterAuthPlugin {
  return {
    id: "academorix-workspace-host-guard",
    hooks: {
      before: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const refusal = await workspaceHostRefusal(
              { origin: ctx.headers?.get("origin"), body: ctx.body, query: ctx.query },
              liveWorkspaceHostRules(origins()),
              liveSlugHeld,
            );
            if (!refusal) return;
            throw new APIError("FORBIDDEN", {
              message: refusal === "origin" ? SITE_ORIGIN_REFUSAL : SITE_CALLBACK_REFUSAL,
            });
          }),
        },
      ],
    },
  };
}
