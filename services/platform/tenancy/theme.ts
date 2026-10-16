import {
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";
import { planCapabilities } from "@academorix/api";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  defineFonts,
  isBaselineInput,
  normaliseColor,
  readTenantTheme,
  validateTenantTheme,
  type TenantThemeInput,
} from "@academorix/theming";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, files, settings } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { createModuleSettings, tenantUuidOf } from "../../lib/module-settings";
import { idempotent } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import type { TenantThemeInputWire, TenantThemeWire } from "../../lib/contracts/tenancy";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { recordChanged } from "../live/events";
import { tenantUpdated } from "./events";
import { getOrm } from "./orm";
import { planOf } from "./plans";

/*
 * The academy's Tenant Theme Input (spec 043): logo pair, primary + accent colour, radius step,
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
 *
 * Storage (spec 049, task 9): the theme is the tenant-scope key `branding.theme` of the Settings
 * Service (./settings.ts; written only here, so the key is `operatorOnly`). `tenants.theme`
 * is the pre-049 column: its value is copied into the key on first read (and by the hourly
 * `tenancy-move-themes` sweep for academies nobody opens), then cleared; until the sweep has
 * found nothing left, summaries fall back to a column that still holds a theme.
 */

const BRANDING = "academyBranding";
export const BRANDING_NOT_IN_PLAN = "Academy branding is not included in this academy's plan";

/** The `academyBranding` entitlement for the academy `em` is bound to (caller's AuthData). */
async function brandingEntitled(em: EntityManager): Promise<boolean> {
  const plan = (await planOf(em))?.plan ?? null;
  if (!planCapabilities(plan).includes(BRANDING)) return false;
  return (await config.capabilityFlag({ key: BRANDING })).on;
}

const FONTS = defineFonts({ baseline: ACADEMORIX_FONT_BASELINE, fonts: ACADEMORIX_VETTED_FONTS });

interface Stored {
  theme: Record<string, unknown> | null;
}

const store = createModuleSettings<Stored>({
  module: "branding",
  fields: ["theme"],
  defaults: () => ({ theme: null }),
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:branding-move",
  legacy: {
    async peek(em) {
      const [row] = await em.execute<{ theme: Record<string, unknown> | null }[]>(
        `SELECT theme FROM tenants WHERE id = ?::uuid AND theme IS NOT NULL`,
        [tenantUuidOf(em)],
      );
      return row?.theme ? { values: { theme: row.theme }, updatedBy: null } : null;
    },
    async drop(tenantId) {
      await withGlobal(await getOrm(), (own) =>
        own.execute(`UPDATE tenants SET theme = NULL WHERE id = ?::uuid`, [
          fromPublicId("tenant", tenantId),
        ]),
      );
    },
  },
});

/** The academy's stored theme (the `em` is bound to the caller's academy). */
async function themeOf(em: EntityManager): Promise<TenantThemeInput | null> {
  return storedTheme((await store.read(em)).values.theme);
}

/**
 * The themes of several academies, for work with no member behind it (the summaries, the sign-in
 * profile): the settings value, else a pre-049 column that still holds one.
 */
export async function themesOf(
  rows: readonly { id: string; theme: unknown }[],
): Promise<Map<string, TenantThemeInputWire | null>> {
  const out = new Map<string, TenantThemeInputWire | null>();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 50) {
    try {
      const { tenants } = await settings.tenantValues({
        tenantIds: ids.slice(i, i + 50),
        keys: ["branding.theme"],
      });
      for (const t of tenants) out.set(t.tenantId, themeWire(t.values["branding.theme"]));
    } catch (e) {
      warn("tenancy: academy themes unreadable", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  for (const r of rows) if (!out.get(r.id)) out.set(r.id, themeWire(r.theme));
  return out;
}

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
  APIError.invalidArgument(message).withDetails({
    findings,
    fields: findings.map((f) => ({ field: f.subject, message: f.code })),
  });

/** The stored theme on the wire (summaries for email, the theme endpoint). */
export const themeWire = (raw: unknown): TenantThemeInputWire | null => toWire(storedTheme(raw));

const toWire = (t: TenantThemeInput | null): TenantThemeInputWire | null =>
  t && {
    logo: { ...t.logo },
    primary: t.primary,
    accent: t.accent,
    radius: t.radius,
    fontId: t.fontId,
    defaultMode: t.defaultMode,
    allowUserMode: t.allowUserMode,
  };

/**
 * A newly chosen uploaded logo (`fil_…`) must be the caller's own `brand_logo` upload; files then
 * attaches it to the academy, which makes it readable by every member (the shell shows it).
 * Refs already in the stored theme were attached when they were first saved.
 */
async function attachLogos(
  next: TenantThemeInput | null,
  prev: TenantThemeInput | null,
  tenantId: string,
): Promise<void> {
  const known = new Set([prev?.logo.light, prev?.logo.dark]);
  const ids = [
    ...new Set([next?.logo.light, next?.logo.dark].filter((v): v is string => !!v)),
  ].filter((v) => v.startsWith("fil_") && !known.has(v));
  if (!ids.length) return;
  const { files: info } = await files.fileInfo({ fileIds: ids });
  if (info.length !== ids.length || info.some((f) => f.purpose !== "brand_logo"))
    throw refused("logo must be an uploaded academy logo", [
      { code: "BRAND_TENANT_LOGO_INVALID", subject: "logo", expected: null },
    ]);
  await files.attachFiles({ fileIds: ids, ownerId: tenantId, readers: [] });
}

/** `GET /tenancy/theme` — the active academy's theme. */
export const tenantTheme = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/theme" },
  async (): Promise<TenantThemeWire> =>
    guard(async () => {
      const a = tenantCaller();
      const mayEdit = can(a, "settings.tenant.edit", null);
      const { theme, entitled } = await withTenant(await getOrm(), a, async (em) => ({
        theme: await themeOf(em),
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
        theme: toWire(theme),
        canEdit: mayEdit && entitled,
      };
    }),
);

export interface SaveTenantThemeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** null resets to the Academorix defaults. */
  theme: TenantThemeInputWire | null;
}

/** `PATCH /tenancy/theme` — save (or reset) the academy's theme. */
export const saveTenantTheme = api(
  { expose: true, auth: true, method: "PATCH", path: "/tenancy/theme" },
  async (req: SaveTenantThemeRequest): Promise<TenantThemeWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      if (req.theme && !(await withTenant(await getOrm(), a, (em) => brandingEntitled(em))))
        throw APIError.failedPrecondition(BRANDING_NOT_IN_PLAN);
      const read = req.theme ? readTenantTheme(req.theme) : null;
      if (req.theme && !read) throw APIError.invalidArgument("theme is not an object");
      const input = read && isDefault(read) ? null : read;
      if (read) {
        // Unknown enum values are defaulted by readTenantTheme; refuse them explicitly instead.
        if (req.theme!.radius !== read.radius)
          throw refused("radius is none | sm | md | lg | full", [
            { code: "BRAND_TENANT_RADIUS_INVALID", subject: "radius", expected: null },
          ]);
        if (req.theme!.defaultMode !== read.defaultMode)
          throw refused("defaultMode is light | dark | system", [
            { code: "BRAND_TENANT_MODE_INVALID", subject: "defaultMode", expected: null },
          ]);
        const errors = validateTenantTheme(read, { fonts: FONTS }).filter(
          (f) => f.severity === "error",
        );
        if (errors.length)
          throw refused(
            `theme refused: ${errors.map((f) => f.code).join(", ")}`,
            errors.map((f) => ({ code: f.code, subject: f.subject, expected: f.expected ?? null })),
          );
      }
      if (input) {
        // 1.1: colours are stored as oklch.
        input.primary = normaliseColor(input.primary);
        input.accent = normaliseColor(input.accent);
      }
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "saveTenantTheme", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          await attachLogos(input, await withTenant(orm, a, (em) => themeOf(em)), a.tenantID);
          const before = await withTenant(orm, a, async (em) => {
            const current = await store.read(em);
            const prev = storedTheme(current.values.theme);
            await store.write(
              em,
              current,
              { theme: input ? { version: 1, ...input } : null },
              a.userID,
            );
            return prev;
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
            target: { type: "settings", id: a.tenantID, label: "Branding" },
            changes: [
              { field: "theme", before: toWire(before), after: toWire(input), class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await tenantUpdated.publish({
            version: 1,
            tenantId: a.tenantID,
            fields: ["theme"],
            occurredAt: new Date().toISOString(),
          });
          // Live tables: the branding screen and every session's tenant context refetch.
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                a.grantedPaths[0]?.split(".")[0] ?? "root",
                "tenant",
                a.tenantID,
                "update",
              ),
            ),
          );
          return {
            tenantId: a.tenantID,
            theme: toWire(input),
            canEdit: true,
          };
        },
      );
    }),
);
