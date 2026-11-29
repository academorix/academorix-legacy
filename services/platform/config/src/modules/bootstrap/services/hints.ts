import type { AcademyBranding } from "@academorix/api";
import { tryFromPublicId } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";

import { hit, type RateLimitKey, type RateLimitRule } from "../../../../../../lib/rate-limit";

/*
 * Branding Hints (Requirement 3). Before sign-in a client may name an academy by an invite token
 * or a workspace slug (`<slug>.academorix.com`, `?workspace=`, a verified custom domain). A hint only chooses which public
 * branding to show — it never selects a tenant for anything else.
 *
 *   - at most one hint applies; an invite wins over a workspace slug (3.4);
 *   - an unknown slug, an inactive academy, an expired / spent / malformed invite → `academy:
 *     null`, same 200 as a request without a hint (3.3) — no existence leak;
 *   - per address, more than 60 hinted requests in a minute → the hint is ignored until the
 *     minute ends (3.5);
 *   - only the public field set leaves (3.6): id, slug, name, logos, theme input, powered-by.
 */

export type Hint =
  | { kind: "invite"; token: string }
  | { kind: "workspace"; slug: string }
  | { kind: "host"; host: string };

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** `<ten_…>.<random>` (iam/invites.ts); the shape only — iam checks the credential. */
const INVITE = /^[a-z]{3}_[A-Za-z0-9]{8,64}\.[A-Za-z0-9_-]{16,128}$/;
/** A dotted hostname (a verified custom domain, rows 20.15 / 20.27); tenancy checks the rest. */
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** At most one hint: an invite, then a workspace slug, then a custom-domain host. */
export function pickHint(q: {
  invite?: string | null;
  workspace?: string | null;
  host?: string | null;
}): Hint | null {
  const token = q.invite?.trim();
  if (token && INVITE.test(token)) return { kind: "invite", token };
  const slug = q.workspace?.trim().toLowerCase();
  if (slug && SLUG.test(slug)) return { kind: "workspace", slug };
  const host = q.host?.trim().toLowerCase();
  if (host && HOST.test(host)) return { kind: "host", host };
  return null;
}

export const HINT_RULE: RateLimitRule = { bucket: "bootstrap-hint", max: 60, windowMs: 60_000 };

/**
 * Every bootstrap request, hinted or not, per address. Generous on purpose: an app launch is
 * one request, and a school or club network puts many devices behind one address.
 */
export const BOOTSTRAP_RULE: RateLimitRule = {
  bucket: "bootstrap-ip",
  max: 120,
  windowMs: 60_000,
};

/** Count one request from `address` under `rule`; false once the window's allowance is spent. */
export async function withinLimit(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  address: string,
  now = Date.now(),
): Promise<boolean> {
  try {
    await hit(counter, rule, address, now);
    return true;
  } catch (e) {
    if (e instanceof APIError && e.code === "resource_exhausted") return false;
    return true; // counter unavailable: best effort, like every public limit here
  }
}

/** Count one hinted request from `address`; false once the minute's allowance is spent. */
export const hintAllowed = (
  counter: IntKeyspace<RateLimitKey>,
  address: string,
  now = Date.now(),
): Promise<boolean> => withinLimit(counter, HINT_RULE, address, now);

/** What config needs from the owners to resolve a hint (bound to ~encore/clients in api.ts). */
export interface HintOwners {
  inviteAcademy(token: string): Promise<string | null>;
  academyBySlug(slug: string): Promise<AcademyProfileLike | null>;
  /** The academy a verified custom domain belongs to, or null. */
  academyByHost(host: string): Promise<AcademyProfileLike | null>;
  academyById(tenantId: string): Promise<AcademyProfileLike | null>;
}

export interface AcademyProfileLike {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  brandColor: string;
  /** The academy theme's logo pair (spec 043); wins over the legacy `logoUrl`. */
  theme?: { logo: { light: string | null; dark: string | null } } | null;
}

/** The public field set only (Property 6): nothing else of the academy record leaves. */
export function toBranding(p: AcademyProfileLike): AcademyBranding {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    // The Branding page writes the theme's logos; `logoUrl` is the pre-043 column. Each slot
    // stays in its own place (#16): a dark-backgrounds-only logo is never answered as `light`.
    logo: {
      light: p.theme?.logo.light ?? (p.theme?.logo.dark ? null : p.logoUrl),
      dark: p.theme?.logo.dark ?? null,
    },
    theme: { brandColor: p.brandColor || null },
    poweredBy: true,
  };
}

/**
 * A signed-out hint answer: an uploaded `fil_…` ref is readable by members only (it needs a
 * signed URL), so only https addresses leave here. The light logo falls back to `logoUrl`, which
 * tenancy sets to the logo's public `brand-assets` copy (row 15.31); else the academy initial.
 */
function publicBranding(p: AcademyProfileLike): AcademyBranding {
  const b = toBranding(p);
  const https = (v: string | null) => (v?.startsWith("https://") ? v : null);
  // `logoUrl` is the public copy of the light logo, or of the dark one when that is the only one.
  const darkOnly = !b.logo.light && !!b.logo.dark;
  return {
    ...b,
    logo: {
      light: https(b.logo.light) ?? (darkOnly ? null : https(p.logoUrl)),
      dark: https(b.logo.dark) ?? (darkOnly ? https(p.logoUrl) : null),
    },
  };
}

/** Resolve a hint to public branding; any miss or owner failure is `null`. */
export async function resolveHint(
  hint: Hint | null,
  owners: HintOwners,
): Promise<AcademyBranding | null> {
  if (!hint) return null;
  try {
    if (hint.kind === "invite") {
      const tenantId = await owners.inviteAcademy(hint.token);
      if (!tenantId || !tryFromPublicId("tenant", tenantId)) return null;
      const p = await owners.academyById(tenantId);
      return p ? publicBranding(p) : null;
    }
    const p =
      hint.kind === "workspace"
        ? await owners.academyBySlug(hint.slug)
        : await owners.academyByHost(hint.host);
    return p ? publicBranding(p) : null;
  } catch (e) {
    warn("config: branding hint not resolved", {
      kind: hint.kind,
      error: e instanceof Error ? e.name : "unknown",
    });
    return null;
  }
}
