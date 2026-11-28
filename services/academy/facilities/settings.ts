import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { hireRulesFrom, type HireRules } from "./hire-quote-input";
import { getOrm } from "./orm";
import { DEFAULT_CURRENCY, FACILITIES_SETTINGS_PREFIX } from "./settings-definitions";

/*
 * Facility settings live in the Settings Service (spec 049, row 2.8): the `facilities.*` keys in
 * ./settings-definitions.ts. Read with the academy's own tenant (`tenantValuesInternal`; the
 * caller's AuthData picked it), written as the saving member through settings' system move
 * (`importLegacyOverrides`, actor = the member) after facilities' own permission check —
 * the marketing pattern (comms/marketing/settings.ts).
 *
 * The data move: an academy's former `facility_settings` row is copied into Setting Values on its
 * first read, then deleted. The copy is idempotent (an equal value is left alone), so two reads
 * racing move it once.
 */

export interface FacilitySettings {
  publicBookingEnabled: boolean;
  currency: string;
}

/** Setting Value → field, with the declared defaults when nothing usable is stored. */
export function settingsFrom(
  entries: readonly { key: string; value: unknown }[],
): FacilitySettings {
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  const enabled = v("facilities.publicBooking.enabled");
  const currency = v("facilities.currency");
  return {
    publicBookingEnabled: typeof enabled === "boolean" ? enabled : false,
    currency:
      typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : DEFAULT_CURRENCY,
  };
}

/** Copy the academy's former `facility_settings` row into Setting Values, then drop it. */
async function moveLegacyRow(em: EntityManager, tenantId: string): Promise<void> {
  const [row] = await em.execute<{ public_booking_enabled: boolean; currency: string }[]>(
    `SELECT public_booking_enabled, currency FROM facility_settings WHERE tenant_id = ?::uuid`,
    [fromPublicId("tenant", tenantId)],
  );
  if (!row) return;
  await settings.importLegacyOverrides({
    rows: [
      {
        layer: "tenant",
        tenantId,
        key: "facilities.publicBooking.enabled",
        value: row.public_booking_enabled,
      },
      { layer: "tenant", tenantId, key: "facilities.currency", value: row.currency },
    ],
    actor: "system:facilities-move",
  });
  // Its own committed step: the import is already committed in settings, so a rollback of the
  // caller's transaction must not bring the row back (a later read would re-import it over a
  // value saved since).
  await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
    own.execute(`DELETE FROM facility_settings WHERE tenant_id = ?::uuid`, [
      fromPublicId("tenant", tenantId),
    ]),
  );
}

/** The academy's effective facility settings (defaults where nothing is stored). */
export async function readFacilitySettings(
  em: EntityManager,
  tenantId: string,
): Promise<FacilitySettings> {
  await moveLegacyRow(em, tenantId);
  const { entries } = await settings.tenantValuesInternal({
    tenantId,
    prefix: FACILITIES_SETTINGS_PREFIX,
  });
  return settingsFrom(entries);
}

/** Write the changed keys as `by` (a `usr_…`); answers the values now in effect. */
export async function writeFacilitySettings(
  em: EntityManager,
  tenantId: string,
  patch: Partial<FacilitySettings>,
  by: string,
): Promise<FacilitySettings> {
  const current = await readFacilitySettings(em, tenantId);
  const rows = [
    patch.publicBookingEnabled !== undefined &&
    patch.publicBookingEnabled !== current.publicBookingEnabled
      ? { key: "facilities.publicBooking.enabled", value: patch.publicBookingEnabled }
      : null,
    patch.currency !== undefined && patch.currency !== current.currency
      ? { key: "facilities.currency", value: patch.currency }
      : null,
  ]
    .filter((r): r is { key: string; value: boolean | string } => r !== null)
    .map((r) => ({ layer: "tenant" as const, tenantId, ...r }));
  if (rows.length) await settings.importLegacyOverrides({ rows, actor: by });
  return { ...current, ...patch };
}

/**
 * The academy's quote-validity ceiling in days (`facilities.hire.quoteValidMaxDays`, ACA-1501; 90 when unset). A failed read is
 * an error, never the default: an academy that set a shorter ceiling must not get a longer one while settings is down.
 */
export async function readQuoteValidMaxDays(tenantId: string): Promise<number> {
  return (await readHireRules(tenantId)).quoteValidMaxDays;
}

/**
 * The academy's hire rules (VN-4): the quote ceiling, the default validity of a new quote (7 days) and the longest single
 * hire (24 hours, at most 14 days). One read of the module's keys. A failed read is an error, never the defaults, for the
 * same reason as above: a shorter limit the academy set must not become a longer one while settings is down.
 */
export async function readHireRules(tenantId: string): Promise<HireRules> {
  const { entries } = await settings.tenantValuesInternal({
    tenantId,
    prefix: FACILITIES_SETTINGS_PREFIX,
  });
  return hireRulesFrom(entries);
}
