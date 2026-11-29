import {
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";
import { planCapabilities } from "@academorix/api";
import { withTenant } from "@academorix/db";
import {
  accentGateFindings,
  defineFonts,
  isBaselineInput,
  normaliseColor,
  readTenantTheme,
  validateTenantTheme,
  type TenantThemeInput,
} from "@academorix/theming";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, files } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../../lib/authz";
import { coded, guard, withCode } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { announce, recordChange } from "../../../../../../lib/realtime/changes";
import type {
  TenantThemeInputWire,
  TenantThemeWire,
} from "../../../../../../lib/contracts/tenancy";
import { brandColorOf } from "../../brand/functions/brand-color";
import { TenantRow } from "../../../database/entities/entities";
import { recordAudit } from "../../tenancy/functions/audit-publish";
import { idempotencyStore } from "../../../infra/cache";
import { tenantUpdated } from "../../../infra/topics";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { rootPathOf } from "../../org/services/org-access";
import { getOrm } from "../../../database/orm";
import { planOf } from "../../tenancy/actions/plans";
import { readStoredTheme, writeStoredTheme } from "../services/theme-store";
import { tenantById } from "../../tenancy/services/tree";

/*
 * The academy's Tenant Theme Input (spec 043): logo pair, tab icon, primary + accent colour, radius step,
 * typeface, default mode and whether members may change mode.
 *
 *   GET   /tenancy/theme   any member of the active academy (the app paints with it)
 *   PATCH /tenancy/theme   `settings.tenant.edit`; idempotent; validated with @academorix/theming
 *                          (the same rules the Branding page shows), colours stored as oklch,
 *                          audited, `tenant-updated` published.
 *
 * Gated by the `academyBranding` entitlement (S.84): the academy's plan includes it AND the
 * capability flag is on for it (config). Today every plan includes it (owner, 2026-10-04); an
 * academy without it reads `canEdit: false` and a save is `failed_precondition`. A reset to the
 * baseline is always allowed.
 */

const BRANDING = "academyBranding";
export const BRANDING_NOT_IN_PLAN = "Academy branding is not included in this academy's plan";

/** The `academyBranding` entitlement for the academy `em` is bound to (caller's AuthData). */
export async function brandingEntitled(em: EntityManager): Promise<boolean> {
  const plan = (await planOf(em))?.plan ?? null;
  if (!planCapabilities(plan).includes(BRANDING)) return false;
  return (await config.capabilityFlag({ key: BRANDING })).on;
}

const FONTS = defineFonts({ baseline: ACADEMORIX_FONT_BASELINE, fonts: ACADEMORIX_VETTED_FONTS });

/** The theme as stored (null = never set, reset, or unreadable). */
export const storedTheme = (raw: unknown): TenantThemeInput | null => readTenantTheme(raw);

/** An input equal to the defaults is stored as null (the baseline). */
const isDefault = (t: TenantThemeInput) =>
  isBaselineInput(t) && t.defaultMode === "dark" && t.allowUserMode;

type RefusalFinding = { code: string; subject: string; expected: string | null };

/**
 * 7.5: a refused theme carries its findings — `findings` for the Branding page, and `fields`
 * (field = the control, message = the finding code) for the shared http error mapping.
 */
const refused = (message: string, findings: RefusalFinding[]) =>
  withCode(
    APIError.invalidArgument(message).withDetails({
      findings,
      fields: findings.map((f) => ({ field: f.subject, message: f.code })),
    }),
    "tenancy_invalid_argument",
  );

/** The stored theme on the wire (summaries for email, the theme endpoint). */
export const themeWire = (raw: unknown): TenantThemeInputWire | null => toWire(storedTheme(raw));

export const toWire = (t: TenantThemeInput | null): TenantThemeInputWire | null =>
  t && {
    logo: { ...t.logo },
    favicon: t.favicon,
    primary: t.primary,
    accent: t.accent,
    radius: t.radius,
    fontId: t.fontId,
    defaultMode: t.defaultMode,
    allowUserMode: t.allowUserMode,
  };

/**
 * A newly chosen uploaded logo or favicon (`fil_…`) must be the caller's own `brand_logo` upload; files then
 * attaches it to the academy, which makes it readable by every member (the shell shows it) and
 * copies it to the public `brand-assets` bucket once clean (row 15.31). Refs already in the stored
 * theme were attached when they were first saved. Answers the logo's public address for emails
 * and the signed-out screens (light, else dark; an https logo as is), or null.
 */
async function attachLogos(
  next: TenantThemeInput | null,
  prev: TenantThemeInput | null,
  tenantId: string,
): Promise<string | null> {
  const logo = next?.logo.light ?? next?.logo.dark ?? null;
  const known = new Set([prev?.logo.light, prev?.logo.dark, prev?.favicon]);
  const ids = [
    ...new Set([next?.logo.light, next?.logo.dark, next?.favicon].filter((v): v is string => !!v)),
  ].filter((v) => v.startsWith("fil_"));
  const fresh = ids.filter((v) => !known.has(v));
  const urls = new Map<string, string | null>();
  if (fresh.length) {
    const { files: info } = await files.fileInfo({ fileIds: fresh });
    if (info.length !== fresh.length || info.some((f) => f.purpose !== "brand_logo"))
      throw refused("logo must be an uploaded academy logo", [
        { code: "BRAND_TENANT_LOGO_INVALID", subject: "logo", expected: null },
      ]);
    const { files: attached } = await files.attachFiles({
      fileIds: fresh,
      ownerId: tenantId,
      readers: [],
    });
    for (const f of attached) urls.set(f.id, f.url);
  }
  if (!logo?.startsWith("fil_")) return logo?.startsWith("https://") ? logo : null;
  if (!urls.has(logo)) {
    const { files: info } = await files.fileInfo({ fileIds: [logo] });
    urls.set(logo, info[0]?.url ?? null);
  }
  return urls.get(logo) ?? null;
}

/** The public address of the theme's column logo if its file is clean now, else null (ACA-1081). */
async function cleanLogoUrl(input: TenantThemeInput | null): Promise<string | null> {
  const logo = input?.logo.light ?? input?.logo.dark ?? null;
  if (!logo?.startsWith("fil_")) return null;
  const { files: info } = await files.fileInfo({ fileIds: [logo] });
  return info[0]?.url ?? null;
}

/** `GET /tenancy/theme` — the active academy's theme. */
export const tenantTheme = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/theme" },
  async (): Promise<TenantThemeWire> =>
    guard(async () => {
      const a = tenantCaller();
      const mayEdit = can(a, "settings.tenant.edit", null);
      const { t, entitled } = await withTenant(await getOrm(), a, async (em) => ({
        t: await tenantById(em, a.tenantID),
        entitled: mayEdit
          ? await brandingEntitled(em).catch((e: unknown) => {
              warn("tenancy: branding entitlement unreadable", {
                error: e instanceof Error ? e.message : String(e),
              });
              return false;
            })
          : false,
      }));
      return {
        tenantId: a.tenantID,
        theme: toWire(storedTheme(await readStoredTheme(a.tenantID, t.theme))),
        canEdit: mayEdit && entitled,
      };
    }),
);

export interface SaveTenantThemeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** null resets to the Academorix defaults. */
  theme: TenantThemeInputWire | null;
}

/**
 * The checked, stored form of a theme save (null = the Academorix baseline): unknown values
 * refused with findings, validated with @academorix/theming, colours as oklch. Shared by
 * `PATCH /tenancy/theme` and the staged theme (theme-draft.ts), so both refuse the same input.
 */
export function checkedTheme(theme: TenantThemeInputWire | null): TenantThemeInput | null {
  const read = theme ? readTenantTheme(theme) : null;
  if (theme && !read)
    throw coded.invalidArgument("tenancy_theme_is_not_object", "theme is not an object");
  const input = read && isDefault(read) ? null : read;
  if (read) {
    // Unknown enum values are defaulted by readTenantTheme; refuse them explicitly instead.
    if (theme!.radius !== read.radius)
      throw refused("radius is none | sm | md | lg | full", [
        { code: "BRAND_TENANT_RADIUS_INVALID", subject: "radius", expected: null },
      ]);
    if (theme!.defaultMode !== read.defaultMode)
      throw refused("defaultMode is light | dark | system", [
        { code: "BRAND_TENANT_MODE_INVALID", subject: "defaultMode", expected: null },
      ]);
    // L22: an accent the contrast gate would have to move is refused here, with the reason, never moved.
    const errors = [
      ...validateTenantTheme(read, { fonts: FONTS }).filter((f) => f.severity === "error"),
      ...accentGateFindings(read),
    ];
    if (errors.length)
      throw refused(
        `theme refused: ${errors
          .map((f) =>
            f.expected
              ? `${f.code} ${f.subject} ${f.mode ?? ""} ${f.expected} (is ${f.actual})`
              : f.code,
          )
          .join("; ")}`,
        errors.map((f) => ({ code: f.code, subject: f.subject, expected: f.expected ?? null })),
      );
  }
  if (input) {
    // 1.1: colours are stored as oklch.
    input.primary = normaliseColor(input.primary);
    input.accent = normaliseColor(input.accent);
  }
  return input;
}

/**
 * Store a checked theme as the caller: logos attached, the legacy mirrors kept in step, audited,
 * `tenant-updated` published, every console tab repainted. The one write path of
 * `PATCH /tenancy/theme` and of a staged theme's apply at Publish (theme-draft.ts). The caller's
 * permission and the plan gate are checked before this.
 */
export async function writeTheme(
  a: AuthData & { tenantID: string },
  input: TenantThemeInput | null,
  idempotencyKey: string,
): Promise<TenantThemeWire> {
  const orm = await getOrm();
  const prev = storedTheme(
    await readStoredTheme(
      a.tenantID,
      await withTenant(orm, a, async (em) => (await tenantById(em, a.tenantID)).theme),
    ),
  );
  const logoUrl = await attachLogos(input, prev, a.tenantID);
  await writeStoredTheme(a.tenantID, input ? { version: 1, ...input } : null, a.userID);
  await withTenant(orm, a, async (em) => {
    // ACA-1081: the row lock orders this save with files' brand-logo-ready handler (which takes
    // it too), so neither overwrites the other's logo address.
    await em.findOne(
      TenantRow,
      { id: a.tenantID as never },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    const t = await tenantById(em, a.tenantID);
    // #18: the theme is the brand colour's source; keep the legacy column in step.
    if (input?.primary) t.brandColor = brandColorOf({ brandColor: t.brandColor, theme: input });
    // The legacy column now carries the logo's public address: emails and the
    // signed-out screens read it (a theme `fil_…` ref needs a member's signed URL). A logo still
    // being checked has none yet (ACA-1081); ask again under the lock in case its scan finished
    // meanwhile, else brand-logo-ready stores it once clean.
    t.logoUrl = logoUrl ?? (await cleanLogoUrl(input));
    await em.flush();
  });
  const before = prev;
  await recordAudit(a, a.tenantID, {
    action: "settings.updated",
    scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
    target: { type: "settings", id: a.tenantID, label: "Branding" },
    changes: [{ field: "theme", before: toWire(before), after: toWire(input), class: "public" }],
    idempotencyKey,
  });
  await tenantUpdated.publish({
    version: 1,
    tenantId: a.tenantID,
    fields: ["theme"],
    occurredAt: new Date().toISOString(),
  });
  // Live: every console tab repaints with the new brand (ids only).
  await announce(
    recordChanged.publish(
      recordChange(a.tenantID, await rootPathOf(a.tenantID), "theme", a.tenantID, "update"),
    ),
  );
  return {
    tenantId: a.tenantID,
    theme: toWire(input),
    canEdit: true,
  };
}

/** `PATCH /tenancy/theme` — save (or reset) the academy's theme. */
export const saveTenantTheme = api(
  { expose: true, auth: true, method: "PATCH", path: "/tenancy/theme" },
  async (req: SaveTenantThemeRequest): Promise<TenantThemeWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      if (req.theme && !(await withTenant(await getOrm(), a, (em) => brandingEntitled(em))))
        throw coded.failedPrecondition("tenancy_branding_not_in_plan", BRANDING_NOT_IN_PLAN);
      const input = checkedTheme(req.theme);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveTenantTheme",
          key: req.idempotencyKey,
        },
        () => writeTheme(a, input, req.idempotencyKey),
      );
    }),
);
