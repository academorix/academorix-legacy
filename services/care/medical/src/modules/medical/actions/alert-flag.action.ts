import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import { publishStatus } from "./api.action";
import { CardRow, ProfileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The "Medical alert" flag safety shows coaches and reception (ACA-2151, D6). Medical computes it
 * (`hasEmergencyAlert`: a severe / anaphylaxis allergy, or an emergency plan) and publishes it on
 * `medical-status-changed` after every write. Records published under an older rule (rule 1
 * counted any condition, which told a coach a condition exists without the guardian's Medical
 * sharing consent) carry `alert_rule < ALERT_RULE`; this job republishes each once and marks it.
 * The event carries the flag only, never a value.
 */

/** The rule the flag is published under now (see migration 8). */
export const ALERT_RULE = 2;

/** At most this many athletes per academy per run; the rest follow on the next run. */
const PER_RUN = 500;

/** Academies with a record still on an older rule: ids only, read before any tenant is set. */
async function staleTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM cards WHERE alert_rule < ?
       UNION SELECT tenant_id::text AS tenant_id FROM profiles WHERE alert_rule < ?`,
      [ALERT_RULE, ALERT_RULE],
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * One academy: republish the flag of every athlete whose card or profile is on an older rule,
 * then mark both records. Marked only after the publish lands, so a failed publish retries.
 */
export async function republishAlertFlagsFor(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const stale = { alertRule: { $lt: ALERT_RULE } };
  const ids = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const cards = await em.find(CardRow, stale, { fields: ["athleteId"], limit: PER_RUN });
    const profiles = await em.find(ProfileRow, stale, { fields: ["athleteId"], limit: PER_RUN });
    return [...new Set([...cards, ...profiles].map((r) => r.athleteId as unknown as string))].slice(
      0,
      PER_RUN,
    );
  });
  for (const athleteId of ids) {
    await publishStatus(tenantId, athleteId, "card");
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const where = { athleteId: athleteId as never };
      await em.nativeUpdate(CardRow, where, { alertRule: ALERT_RULE });
      await em.nativeUpdate(ProfileRow, where, { alertRule: ALERT_RULE });
    });
  }
  return ids.length;
}

export const republishAlertFlags = api(
  { expose: false, method: "POST", path: "/internal/medical/alert-flags/republish" },
  async (): Promise<{ tenants: number; athletes: number }> => {
    const out = { tenants: 0, athletes: 0 };
    for (const t of await staleTenants())
      try {
        out.athletes += await republishAlertFlagsFor(t);
        out.tenants++;
      } catch (e) {
        error("medical alert flag republish failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return out;
  },
);
