import {
  DEFAULT_AUTONOMY_POLICY,
  DEFAULT_PICKUP_POLICY,
  DEFAULT_RATIO_RULES,
  type AutonomyPolicy,
  type PickupPolicy,
  type RatioRule,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import { legacySettingsDeleteOn, unsavedLegacyRows } from "../../../../../../lib/legacy-settings";
import { settingsChanged } from "../../../../../../platform/settings/src/infra/topics";
import { dropConsentPolicy } from "../services/consent-policy";
import { getOrm } from "../../../database/orm";

/*
 * Safety policy lives in the Settings Service (spec 049, row 2.8): the `safety.*` keys in
 * ./settings-definitions.ts. Read with the academy's own tenant (`tenantValuesInternal`), written
 * as the saving member through settings' system move (`importLegacyOverrides`, actor = the
 * member) after safety's own `safety.manage` check, validation and audit — the marketing and
 * facilities pattern.
 *
 * The data move: an academy's former `safety_settings` row is copied into Setting Values on its
 * first read in this process, then deleted once the platform switch
 * `platform.legacySettings.delete.enabled` is on (off by default: the row stays). The copy is idempotent (an equal value is left alone),
 * so two reads racing move it once.
 *
 * Reads sit on hot paths (every roll-call, pickup and ratio check), so the answer is cached per
 * academy for FRESH_MS and dropped on `settings-changed` and on this instance's own writes.
 */

export interface Settings {
  ratioRules: RatioRule[];
  pickupPolicy: PickupPolicy;
  autonomy: AutonomyPolicy[];
  region: string;
}

const FRESH_MS = 30_000;

const cache = new Map<string, { at: number; value: Settings }>();
const moved = new Set<string>();

export const _safetySettingsCache = new Subscription(settingsChanged, "safety-settings-cache", {
  handler: async (e) => {
    if (e.tenantId === null) cache.clear();
    else cache.delete(e.tenantId);
    // consent.photo.reaskUnversioned (ACA-1883) is read through the same event.
    dropConsentPolicy(e.tenantId);
  },
});

const FIELDS = ["ratioRules", "pickupPolicy", "autonomy", "region"] as const;
type Field = (typeof FIELDS)[number];

/** Setting Value → field, with the declared defaults where nothing usable is stored. */
export function settingsFrom(entries: readonly { key: string; value: unknown }[]): Settings {
  const v = (f: Field) => {
    const e = entries.find((x) => x.key === `safety.${f}`)?.value;
    return e === null || e === undefined ? undefined : e;
  };
  const rules = v("ratioRules");
  const pickup = v("pickupPolicy");
  const autonomy = v("autonomy");
  const region = v("region");
  return {
    ratioRules: Array.isArray(rules) ? (rules as RatioRule[]) : [...DEFAULT_RATIO_RULES],
    pickupPolicy:
      pickup && typeof pickup === "object"
        ? ({ ...DEFAULT_PICKUP_POLICY, ...(pickup as object) } as PickupPolicy)
        : { ...DEFAULT_PICKUP_POLICY },
    autonomy:
      Array.isArray(autonomy) && autonomy.length
        ? (autonomy as AutonomyPolicy[])
        : [DEFAULT_AUTONOMY_POLICY],
    region: typeof region === "string" && region ? region : "default",
  };
}

/** Copy the academy's former `safety_settings` row into Setting Values, then drop it. */
async function moveLegacyRow(em: EntityManager, tenantId: string): Promise<void> {
  if (moved.has(tenantId)) return;
  const raw = fromPublicId("tenant", tenantId);
  const [row] = await em.execute<
    {
      ratio_rules: unknown;
      pickup_policy: unknown;
      autonomy: unknown;
      region: string;
    }[]
  >(
    `SELECT ratio_rules, pickup_policy, autonomy, region FROM safety_settings
      WHERE tenant_id = ?::uuid`,
    [raw],
  );
  if (row) {
    const all = [
      { layer: "tenant" as const, tenantId, key: "safety.ratioRules", value: row.ratio_rules },
      { layer: "tenant" as const, tenantId, key: "safety.pickupPolicy", value: row.pickup_policy },
      { layer: "tenant" as const, tenantId, key: "safety.autonomy", value: row.autonomy },
      { layer: "tenant" as const, tenantId, key: "safety.region", value: row.region },
    ];
    // Launch batch G: the delete is off until the owner turns it on. While it is off the row
    // stays, so only keys the academy has not saved yet are copied (a value saved since is kept).
    const read = (req: { tenantId: string; prefix: string }) => settings.tenantValuesInternal(req);
    const drop = await legacySettingsDeleteOn(read, tenantId);
    const rows = drop ? all : await unsavedLegacyRows(read, tenantId, ["safety."], all);
    if (rows.length) await settings.importLegacyOverrides({ rows, actor: "system:safety-move" });
    // Its own committed step: the import is already committed in settings, so a rollback of the
    // caller's transaction must not bring the row back (a later read would re-import it over a
    // value saved since).
    if (drop)
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM safety_settings WHERE tenant_id = ?::uuid`, [raw]),
      );
  }
  moved.add(tenantId);
}

/** The academy's effective safety policy (defaults where nothing is stored). */
export async function loadSettings(em: EntityManager, tenantId: string): Promise<Settings> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < FRESH_MS) return structuredClone(hit.value);
  await moveLegacyRow(em, tenantId);
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "safety." });
  const value = settingsFrom(entries);
  cache.set(tenantId, { at: Date.now(), value });
  return structuredClone(value);
}

/** Write the changed keys as `by` (a `usr_…`). */
export async function saveSettings(
  tenantId: string,
  current: Settings,
  next: Settings,
  by: string,
): Promise<void> {
  const rows = FIELDS.filter((f) => JSON.stringify(next[f]) !== JSON.stringify(current[f])).map(
    (f) => ({ layer: "tenant" as const, tenantId, key: `safety.${f}`, value: next[f] }),
  );
  if (rows.length) await settings.importLegacyOverrides({ rows, actor: by });
  cache.delete(tenantId);
}
