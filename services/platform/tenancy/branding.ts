import { planCapabilities } from "@academorix/api";
import { academyEmailPalette } from "@academorix/backend-kit/academy-email-palette";
import type { EmailPalette } from "@academorix/theming/email";
import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { config } from "~encore/clients";

import { guard } from "../../lib/errors";
import type { TenantThemeInputWire } from "../../lib/contracts/tenancy";
import { authAs } from "../../lib/synthetic-auth";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";
import { planOf } from "./plans";
import { themeWire } from "./theme";

/*
 * Spec 057 §4.2 (V.6): the one branding read every surface (email, push, PDF) takes. The plan
 * gate lives here only: an academy without `academyBranding` gets `source: "fallback"`
 * (Academorix frame) and no caller checks the plan itself. The academy name is always returned
 * because copy needs it; only the frame (logo, palette, theme, from-name) falls back.
 *
 * shortcut: no `tenancy-runtime` cache (5 min, invalidated by `tenant-updated`) and no
 * `branding.email.*` / `branding.fallback` settings keys yet (V.7) — the from-name is the
 * sanitised academy name, reply-to is null. Add both when V.7 lands.
 */

export interface AcademyBranding {
  academy: { id: string; name: string; shortName: string | null };
  /** The academy logo for email (absolute URL), null = name only. */
  logoUrl: string | null;
  /** Email band / keyline, contrast-checked; null = the Academorix night band and volt rule. */
  palette: EmailPalette | null;
  theme: TenantThemeInputWire | null;
  /** Display name before notifications@academorix.com; null = plain "Academorix". */
  email: { fromName: string | null; replyTo: string | null };
  /** The academy's working language (en | ar), the fallback for its mail. */
  defaultLocale: string | null;
  source: "academy" | "fallback";
}

const BRANDING = "academyBranding";

// Display names that would pass for Academorix or a mailbox provider's own mail.
const IMPERSONATION =
  /academorix|figentra|gmail|google|outlook|microsoft|hotmail|yahoo|icloud|apple|postmaster|mailer-daemon|no-?reply/i;

/**
 * The From display name: CR/LF, quotes, `<>`, `@` and URLs stripped, at most 64 characters;
 * null when nothing usable is left or the name impersonates Academorix or a mail provider.
 */
export function sanitiseFromName(raw: string | null | undefined): string | null {
  const clean = (raw ?? "")
    .replace(/(?:https?:\/\/|www\.)\S*/gi, "")
    .replace(/[\r\n]/g, " ")
    .replace(/["'`<>@]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64)
    .trim();
  if (!clean || IMPERSONATION.test(clean)) return null;
  return clean;
}

/** Pure: the branding for an academy row, given whether it is entitled to its own frame. */
export function resolveBranding(
  t: {
    id: string;
    name: string;
    logoUrl: string | null;
    theme: unknown;
    defaultLocale: string | null;
  },
  entitled: boolean,
): AcademyBranding {
  const base = {
    academy: { id: t.id, name: t.name, shortName: null },
    defaultLocale: t.defaultLocale,
  };
  if (!entitled)
    return {
      ...base,
      logoUrl: null,
      palette: null,
      theme: null,
      email: { fromName: null, replyTo: null },
      source: "fallback",
    };
  return {
    ...base,
    logoUrl: t.logoUrl,
    palette: academyEmailPalette(t.theme),
    theme: themeWire(t.theme),
    email: { fromName: sanitiseFromName(t.name), replyTo: null },
    source: "academy",
  };
}

async function isEntitled(tenantId: string): Promise<boolean> {
  const orm = await getOrm();
  const plan = await withTenant(orm, { tenantID: tenantId }, (em) => planOf(em));
  if (!planCapabilities(plan?.plan ?? null).includes(BRANDING)) return false;
  const authData = authAs({ tenantID: tenantId, name: "Branding" });
  return (await config.capabilityFlag({ key: BRANDING }, { authData })).on;
}

/** `brandingFor(tenantId)` — internal; null for an unknown academy. */
export const brandingFor = api(
  { expose: false, method: "POST", path: "/internal/tenancy/branding" },
  async (req: { tenantId: string }): Promise<{ branding: AcademyBranding | null }> =>
    guard(async () => {
      const orm = await getOrm();
      const t = await withGlobal(orm, (em) => em.findOne(TenantRow, { id: req.tenantId as never }));
      if (!t) return { branding: null };
      // An entitlement read that fails gives the Academorix frame; the send still goes out.
      const ok = await isEntitled(t.id).catch(() => false);
      return {
        branding: resolveBranding(
          {
            id: t.id,
            name: t.name,
            logoUrl: t.logoUrl ?? null,
            theme: t.theme,
            defaultLocale: t.defaultLocale ?? null,
          },
          ok,
        ),
      };
    }),
);
