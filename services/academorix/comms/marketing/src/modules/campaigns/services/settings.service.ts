import {
  CONTACT_CONFIRM_DAYS_DEFAULT,
  DEFAULT_CONSENT_TEXT_VERSION,
  MARKETING_DEFAULTS,
  validatePolicy,
  type MarketingPolicy,
} from "@academorix/domain";
import { toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { getOrm } from "../../../database/orm";
import { DEFAULT_CONSENT_TEXT } from "../functions/settings-definitions.function";
import { tid } from "./tenant-sql.service";

export { DEFAULT_CONSENT_TEXT };

/*
 * Marketing Settings (7.1): the `marketing.*` keys (./settings-definitions.ts) live in the
 * Settings Service (spec 049). Read with the job's own tenant (`tenantValuesInternal` — a
 * scheduled send has no member behind it), written as the saving member through settings'
 * system move (`importLegacyOverrides`, actor = the member) after marketing's own permission
 * check and validation; marketing audits the change.
 *
 * The data move (S.73): an academy's former `marketing_settings` row is copied into Setting
 * Values on its first read, then deleted — the copy is idempotent (an equal value is left alone),
 * so two reads racing move it once.
 */

export interface MarketingSettings extends MarketingPolicy {
  emailFromName: string;
  emailReplyTo: string | null;
  consentText: { en: string; ar: string };
  consentTextVersion: string;
  /** Days a CSV import's double opt-in link works (row 2.75). */
  importConfirmDays: number;
  /** Optimistic-concurrency version: the sum of the academy's stored `marketing.*` row versions. */
  version: number;
  updatedBy: string | null;
}

const FIELDS = [
  "emailFromName",
  "emailReplyTo",
  "consentText",
  "consentTextVersion",
  "quietHours",
  "frequencyCap",
  "approvalThreshold",
  "timezone",
  "importConfirmDays",
] as const;
type Field = (typeof FIELDS)[number];

const defaults = (): MarketingSettings => ({
  emailFromName: "",
  emailReplyTo: null,
  consentText: DEFAULT_CONSENT_TEXT,
  consentTextVersion: DEFAULT_CONSENT_TEXT_VERSION,
  importConfirmDays: CONTACT_CONFIRM_DAYS_DEFAULT,
  ...MARKETING_DEFAULTS,
  version: 0,
  updatedBy: null,
});

/** Copy the academy's former `marketing_settings` row into Setting Values, then drop it. */
async function moveLegacyRow(em: EntityManager, tenantId: string): Promise<void> {
  const [row] = await em.execute<
    { values: Partial<Record<Field, unknown>>; updated_by: string | null }[]
  >(
    `SELECT "values", updated_by::text AS updated_by FROM marketing_settings
      WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  if (!row) return;
  const rows = FIELDS.filter((f) => row.values[f] !== undefined).map((f) => ({
    layer: "tenant" as const,
    tenantId,
    key: `marketing.${f}`,
    value: row.values[f] ?? null,
  }));
  if (rows.length)
    await settings.importLegacyOverrides({
      rows,
      actor: row.updated_by ? toPublicId("user", row.updated_by) : "system:marketing-move",
    });
  // Its own committed step: the import above is already committed in settings, so a rollback of
  // the caller's transaction must not bring the row back (a later read would re-import it over
  // a value saved since).
  await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
    own.execute(`DELETE FROM marketing_settings WHERE tenant_id = ?::uuid`, [tid(own)]),
  );
}

/** The academy's effective `marketing.*` values (defaults where nothing is stored). */
export async function readSettings(em: EntityManager): Promise<MarketingSettings> {
  const tenantId = toPublicId("tenant", tid(em));
  await moveLegacyRow(em, tenantId);
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "marketing." });
  const d = defaults();
  const v = <F extends Field>(f: F): MarketingSettings[F] => {
    const e = entries.find((x) => x.key === `marketing.${f}`);
    return e && e.value !== null && e.value !== undefined
      ? (e.value as MarketingSettings[F])
      : d[f];
  };
  const latest = entries
    .filter((e) => e.updatedAt && e.updatedBy?.startsWith("usr_"))
    .sort((a, b) => (a.updatedAt! < b.updatedAt! ? 1 : -1))[0];
  return {
    emailFromName: v("emailFromName"),
    emailReplyTo: v("emailReplyTo") || null,
    consentText: v("consentText"),
    consentTextVersion: v("consentTextVersion"),
    quietHours: v("quietHours"),
    frequencyCap: v("frequencyCap"),
    approvalThreshold: v("approvalThreshold"),
    timezone: v("timezone"),
    importConfirmDays: v("importConfirmDays"),
    version: entries.reduce((n, e) => n + e.rowVersion, 0),
    updatedBy: latest?.updatedBy ?? null,
  };
}

export type SettingsPatch = Partial<
  Pick<
    MarketingSettings,
    | "emailFromName"
    | "emailReplyTo"
    | "consentText"
    | "quietHours"
    | "frequencyCap"
    | "approvalThreshold"
  >
>;

/** Validation of a patch against the current values (legal bounds, formats). */
export function validatePatch(current: MarketingSettings, patch: SettingsPatch): string[] {
  const next = { ...current, ...patch };
  const out = validatePolicy(next);
  if (next.emailFromName.length > 60) out.push("The sender name is at most 60 characters");
  if (next.emailReplyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.emailReplyTo))
    out.push("Enter a reply-to email address");
  if (!next.consentText.en.trim() || !next.consentText.ar.trim())
    out.push("Write the consent text in English and Arabic");
  if (next.consentText.en.length > 1000 || next.consentText.ar.length > 1000)
    out.push("The consent text is at most 1,000 characters");
  return out;
}

/**
 * Write the changed keys as `by`. Optimistic on `version` (null on a mismatch); a changed
 * consent text gets a new version (records keep the version the person agreed to).
 * shortcut: the version check and the write are two steps, not one transaction across services;
 * a write landing between them wins silently — acceptable for an owner-only settings page.
 */
export async function writeSettings(
  em: EntityManager,
  current: MarketingSettings,
  patch: SettingsPatch,
  expectedVersion: number,
  by: string,
): Promise<MarketingSettings | null> {
  if (current.version !== expectedVersion) return null;
  const textChanged =
    patch.consentText &&
    (patch.consentText.en !== current.consentText.en ||
      patch.consentText.ar !== current.consentText.ar);
  const next: Partial<Record<Field, unknown>> = {
    ...patch,
    ...(patch.emailReplyTo !== undefined ? { emailReplyTo: patch.emailReplyTo || null } : {}),
    ...(textChanged
      ? { consentTextVersion: `${new Date().toISOString().slice(0, 10)}-v${current.version + 1}` }
      : {}),
  };
  const tenantId = toPublicId("tenant", tid(em));
  const rows = FIELDS.filter(
    (f) => next[f] !== undefined && JSON.stringify(next[f]) !== JSON.stringify(current[f]),
  ).map((f) => ({ layer: "tenant" as const, tenantId, key: `marketing.${f}`, value: next[f] }));
  if (rows.length) await settings.importLegacyOverrides({ rows, actor: by });
  return readSettings(em);
}
