import { fromPublicId, withGlobal } from "@academorix/db";
import { settings } from "~encore/clients";

import { legacySettingsDeleteOn, unsavedLegacyRows } from "../../../../../../lib/legacy-settings";
import { getOrm } from "../../../database/orm";

/*
 * The academy's Tenant Theme Input lives in the Settings Service (spec 049 task 9, row 2.8): the
 * tenant-scope key `branding.theme` (declared in ./settings.ts), the same shape the former
 * `tenants.theme` column held (`{ version: 1, ...TenantThemeInput }`; null = the baseline).
 *
 * The data move: an academy's former column value is copied into the key on its first read or
 * write, then the column is cleared. The copy is idempotent (an equal value is left alone), so
 * two reads racing move it once. Writes go through settings' system move with the saving member
 * as the recorded writer, after tenancy's own permission and plan checks (the facilities and
 * marketing pattern). `tenants.brand_color` / `logo_url` stay: they are the public mirrors every
 * wire already reads.
 */

export const THEME_KEY = "branding.theme";

const CHUNK = 10;

async function clearColumn(tenantId: string): Promise<void> {
  // Its own committed step: the copy is already committed in settings, so a rollback of the
  // caller's transaction must not bring the column value back over a later save.
  await withGlobal(await getOrm(), async (em) => {
    await em.execute(`UPDATE tenants SET theme = NULL WHERE id = ?::uuid`, [
      fromPublicId("tenant", tenantId),
    ]);
  });
}

/** Copy a former `tenants.theme` value into Setting Values, then clear the column. */
async function moveLegacyColumn(tenantId: string, legacy: unknown): Promise<void> {
  if (legacy == null) return;
  const all = [{ layer: "tenant" as const, tenantId, key: THEME_KEY, value: legacy }];
  // Launch batch G: the move never clears the column until the owner turns the delete on
  // (`platform.legacySettings.delete.enabled`). While it is off the column keeps its value, so it
  // is copied only while the academy has no saved theme in the Settings Service.
  const read = (req: { tenantId: string; prefix: string }) => settings.tenantValuesInternal(req);
  const drop = await legacySettingsDeleteOn(read, tenantId);
  const rows = drop ? all : await unsavedLegacyRows(read, tenantId, ["branding."], all);
  if (rows.length) await settings.importLegacyOverrides({ rows, actor: "system:theme-move" });
  if (drop) await clearColumn(tenantId);
}

/**
 * The academy's theme setting from the Settings Service only, or null when none is saved. Throws
 * when the Settings Service can't answer (a caller that must not guess retries instead), and
 * never moves the former column (so it is safe while the tenant row is locked; ACA-1081).
 */
export async function readThemeSetting(tenantId: string): Promise<unknown> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "branding." });
  return entries.find((e) => e.key === THEME_KEY)?.value ?? null;
}

/**
 * The stored theme of one academy (raw: pass it to `themeWire` / `storedTheme`). `legacy` is the
 * academy row's `theme` column, moved on the way. An unreachable Settings Service answers the
 * column value (null when already moved), so signed-out screens and emails keep rendering.
 */
export async function readStoredTheme(tenantId: string, legacy: unknown): Promise<unknown> {
  try {
    await moveLegacyColumn(tenantId, legacy);
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "branding." });
    return entries.find((e) => e.key === THEME_KEY)?.value ?? null;
  } catch {
    return legacy ?? null;
  }
}

/** The stored themes of several academies, keyed by academy id (a few reads at a time). */
export async function readStoredThemes(
  rows: readonly { id: string; theme: unknown }[],
): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const themes = await Promise.all(chunk.map((r) => readStoredTheme(r.id, r.theme)));
    chunk.forEach((r, j) => out.set(r.id, themes[j]));
  }
  return out;
}

/** Save (or reset, `theme` null) an academy's theme as `by` (a `usr_…`). */
export async function writeStoredTheme(
  tenantId: string,
  theme: Record<string, unknown> | null,
  by: string,
): Promise<void> {
  await settings.importLegacyOverrides({
    rows: [{ layer: "tenant", tenantId, key: THEME_KEY, value: theme }],
    actor: by,
  });
  // A member's own save replaces the former value, as it did when the column was the store (a
  // reset would otherwise be undone by the next read copying the column again).
  await clearColumn(tenantId);
}

/*
 * The staged theme of the Website editor's Brand tab (plan sites-builder §7.2, review F7): the
 * operator-only key `branding.themeDraft`, written only through theme-draft.ts (its permission,
 * plan and flag checks) and applied at the website's Publish. It never paints anything until
 * then: every reader of the academy's brand reads `branding.theme`.
 */
export const THEME_DRAFT_KEY = "branding.themeDraft";

export interface ThemeState {
  /** The stored theme (raw: pass it to `themeWire` / `storedTheme`). */
  theme: unknown;
  /** Its Setting Values row version (0 = never saved, or reset to the baseline). */
  version: number;
  /** The staged theme (raw: read it with theme-draft.ts), or null. */
  draft: unknown;
}

/**
 * The stored theme with its version, and the staged theme, in one read. Unlike
 * `readStoredTheme`, an unreachable Settings Service is an error here: a staged theme is never
 * compared against, or applied over, a guess.
 */
export async function readThemeState(tenantId: string, legacy: unknown): Promise<ThemeState> {
  await moveLegacyColumn(tenantId, legacy);
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "branding." });
  const theme = entries.find((e) => e.key === THEME_KEY);
  return {
    theme: theme?.value ?? null,
    version: theme?.rowVersion ?? 0,
    draft: entries.find((e) => e.key === THEME_DRAFT_KEY)?.value ?? null,
  };
}

/** Stage (or discard, `draft` null) an academy's theme as `by` (a `usr_…`). */
export async function writeThemeDraft(
  tenantId: string,
  draft: Record<string, unknown> | null,
  by: string,
): Promise<void> {
  await settings.importLegacyOverrides({
    rows: [{ layer: "tenant", tenantId, key: THEME_DRAFT_KEY, value: draft }],
    actor: by,
  });
}
