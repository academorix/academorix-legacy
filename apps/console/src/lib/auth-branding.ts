import type { TenantMembership } from "@academorix/domain";

import { currentWorkspaceHint } from "./workspace-host";

/*
 * Academy Context for the authentication screens (spec 044, Requirement 2.6 / 3.3): when the
 * page is opened with a Workspace Hint (`<slug>.academorix.app`, `?workspace=`), the brand panel
 * shows that academy's logo, name and colour instead of the product carousel.
 *
 * The hint is presentation only — it never chooses the tenant (the session does, after a
 * membership check). Where the branding comes from:
 *
 *   1. the public bootstrap payload resolved from the hint (spec 042, `academy`), and
 *   2. until 042 lands, this browser's own memory of academies it has signed in to (written
 *      after a successful sign-in from `me.memberships` — public fields only: name, slug, logo,
 *      colour). An unknown slug simply gets the product carousel: nothing is disclosed.
 */

export interface AuthAcademy {
  slug: string;
  name: string;
  logoUrl: string | null;
  /** The academy's brand colour (hex). Used as an accent only — never under text. */
  brandColor: string | null;
}

const KEY = "academorix.console.knownAcademies";
const SLUG = /^[a-z0-9-]{1,63}$/;
const HEX = /^#[0-9a-f]{6}$/i;

function readAll(): Record<string, AuthAcademy> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out: Record<string, AuthAcademy> = {};
    for (const [slug, v] of Object.entries(raw)) {
      const a = v as Partial<AuthAcademy>;
      if (!SLUG.test(slug) || typeof a.name !== "string") continue;
      out[slug] = {
        slug,
        name: a.name.slice(0, 120),
        logoUrl:
          typeof a.logoUrl === "string" && a.logoUrl.startsWith("https://") ? a.logoUrl : null,
        brandColor:
          typeof a.brandColor === "string" && HEX.test(a.brandColor) ? a.brandColor : null,
      };
    }
    return out;
  } catch {
    return {};
  }
}

/** After a sign-in: remember this account's academies' public branding on this browser. */
export function rememberAcademies(memberships: readonly TenantMembership[]): void {
  try {
    const all = readAll();
    for (const m of memberships)
      all[m.tenant.slug] = {
        slug: m.tenant.slug,
        name: m.tenant.name,
        logoUrl: m.tenant.logoUrl ?? null,
        brandColor: m.tenant.brandColor ?? null,
      };
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage blocked — the next visit shows the product panel */
  }
}

/**
 * The Academy Context for this page, or null.
 *
 * INTEGRATION(042): replace the device-local lookup with the bootstrap payload —
 * `useBootstrapConfig({ workspace: hint, invite }).data?.academy` (`AcademyBrandingWire`:
 * `{ slug, name, logo: { light, dark }, theme }`), mapping `logo.light` → `logoUrl` and
 * `theme.primary` → `brandColor`; an Invite hint (`invite/[token]`) wins over the workspace.
 */
export function useAuthAcademy(): AuthAcademy | null {
  const hint = currentWorkspaceHint();
  if (!hint) return null;
  return readAll()[hint] ?? null;
}
