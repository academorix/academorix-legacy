import { fromPublicId, withGlobal } from "@academorix/db";
import { settings } from "~encore/clients";

import { getOrm } from "./orm";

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
  await settings.importLegacyOverrides({
    rows: [{ layer: "tenant", tenantId, key: THEME_KEY, value: legacy }],
    actor: "system:theme-move",
  });
  await clearColumn(tenantId);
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
  await clearColumn(tenantId);
}
