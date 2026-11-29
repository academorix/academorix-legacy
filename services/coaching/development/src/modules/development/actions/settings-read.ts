import { toPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { settings } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";
import {
  GOAL_LIMIT_FALLBACK,
  hideAgeFromSetting,
  hideAgeToSetting,
} from "../functions/settings-definitions";

/*
 * development's switches from the Settings Service (row 2.8, store b). A key the academy has never
 * saved there (row version 0) still reads the former `dev_settings.goal_limit` / `card_settings`
 * row until `moveDevelopmentToRegistry` has copied it, so deploy order changes nothing. Read per
 * call (no cache): a saved limit or privacy age must apply at once.
 */

export interface DevelopmentConfig {
  goalLimit: number;
  hideNumbersUnderAge: number | null;
}

/** The former rows, when the academy has them (`null` goalLimit = no dev_settings row). */
export interface LegacyDevelopment {
  goalLimit: number | null;
  hideNumbersUnderAge: number | null;
}

export const KEYS = {
  goalLimit: "development.goalLimit",
  hideAge: "development.hideNumbersUnderAge",
} as const;

/** Pure: the registry entries (rowVersion > 0 = saved) over the former rows over the defaults. */
export function resolveDevelopmentConfig(
  entries: { key: string; value: unknown; rowVersion: number }[],
  legacy: LegacyDevelopment | null,
): DevelopmentConfig {
  const saved = (key: string) => {
    const e = entries.find((x) => x.key === key);
    return e && e.rowVersion > 0 ? e : null;
  };
  const limit = saved(KEYS.goalLimit)?.value ?? legacy?.goalLimit ?? GOAL_LIMIT_FALLBACK;
  const hide = saved(KEYS.hideAge);
  return {
    goalLimit:
      typeof limit === "number" && Number.isInteger(limit) && limit >= 1 && limit <= 10
        ? limit
        : GOAL_LIMIT_FALLBACK,
    hideNumbersUnderAge: hide
      ? hideAgeFromSetting(hide.value)
      : (legacy?.hideNumbersUnderAge ?? null),
  };
}

/** The academy's values (`tenantId` = ten_…); `legacy` are its former rows, if any. */
export async function developmentConfig(
  tenantId: string,
  legacy: LegacyDevelopment | null,
): Promise<DevelopmentConfig> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "development." });
  return resolveDevelopmentConfig(entries, legacy);
}

/** Save the goal limit in the Settings Service as the member who saved it (`usr_…`). */
export async function saveGoalLimit(
  tenantId: string,
  actor: string,
  goalLimit: number,
): Promise<void> {
  await settings.importLegacyOverrides({
    actor,
    rows: [{ layer: "tenant", tenantId, key: KEYS.goalLimit, value: goalLimit }],
  });
}

/** Save the card's hide-numbers age (null = never hide) as the member who saved it. */
export async function saveHideNumbersUnderAge(
  tenantId: string,
  actor: string,
  age: number | null,
): Promise<void> {
  await settings.importLegacyOverrides({
    actor,
    rows: [{ layer: "tenant", tenantId, key: KEYS.hideAge, value: hideAgeToSetting(age) }],
  });
}

interface LegacyRow {
  tenant_id: string;
  goal_limit: number | null;
  hide_age: number | null;
  has_card: boolean;
}

/**
 * Internal, run by a human once after deploy: copy each academy's `dev_settings.goal_limit` and
 * `card_settings` row into the Settings Service. Idempotent: a key already saved there is kept.
 */
export const moveDevelopmentToRegistry = api(
  { expose: false, method: "POST", path: "/internal/development/settings/move" },
  async (): Promise<{ moved: number }> =>
    guard(async () => {
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<LegacyRow[]>(
          `SELECT t.tenant_id::text AS tenant_id, d.goal_limit,
                  c.hide_numbers_under_age AS hide_age, (c.tenant_id IS NOT NULL) AS has_card
             FROM (SELECT tenant_id FROM dev_settings UNION SELECT tenant_id FROM card_settings) t
             LEFT JOIN dev_settings d ON d.tenant_id = t.tenant_id
             LEFT JOIN card_settings c ON c.tenant_id = t.tenant_id`,
        ),
      );
      let moved = 0;
      for (const r of rows) {
        const tenantId = toPublicId("tenant", r.tenant_id);
        const { entries } = await settings.tenantValuesInternal({
          tenantId,
          prefix: "development.",
        });
        const have = new Set(entries.filter((e) => e.rowVersion > 0).map((e) => e.key));
        const want: [string, number][] = [];
        if (r.goal_limit !== null) want.push([KEYS.goalLimit, r.goal_limit]);
        if (r.has_card) want.push([KEYS.hideAge, hideAgeToSetting(r.hide_age)]);
        const out = want
          .filter(([k]) => !have.has(k))
          .map(([key, value]) => ({ layer: "tenant" as const, tenantId, key, value }));
        if (out.length) {
          await settings.importLegacyOverrides({
            rows: out,
            actor: "system:development-settings-move",
          });
          moved++;
        }
      }
      return { moved };
    }),
);
