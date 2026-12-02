/**
 * @file guest-visit-minimise.ts
 * @description ACA-3017 (HIGH: child data, consent): a guest visit keeps only the visit window and
 * the visitor-terms acceptance. The guardian's photo and emergency-treatment answers the desk used
 * to tick when it registered a guest (`guest_visits.consent_photo` / `consent_medical`, for a guest
 * of any age) are legacy: the Consent Centre owns the answer (ACA-2584), registering a guest now
 * stores `false` / `false`, and `consent-legacy-export.ts` hands the old ticks to safety as
 * `paper_legacy` rows. Once an academy's hand-over is done, this clears those ticks so people keeps
 * no second copy of a guardian's answer, and none for an adult guest at all.
 *
 *   flag `care.consentDataMinimum` on   after the academy's hand-over is marked done, the ticks of
 *                                       the guests that hand-over carried are cleared (a count
 *                                       is logged, never an id or a value)
 *   flag off, or a store that can't be read   nothing is cleared: the ticks stay as before
 *
 * Purpose: one flag read and one clearing step for the hand-over to call.
 * Boundary: platform-wide flag (no academy or user switches it); runs in the academy's own tenant
 * context (RLS); never logs a name, an id or a consent value.
 * Runtime: Encore service (people).
 * Governing contract: Linear ACA-3017; packages/academorix/api/src/core/flags.ts.
 */
import { fromPublicId, withTenant } from "@academorix/db";
import { info, warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { getOrm } from "../../../database/orm";

/** The platform flag that turns the clearing on. */
export const CONSENT_DATA_MINIMUM_FLAG = "care.consentDataMinimum";

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const consentDataMinimumGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: CONSENT_DATA_MINIMUM_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("consent data minimum: flag unreadable; guest-visit ticks are kept", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};

/**
 * Clear the old desk ticks of these guests (public athlete ids) once their academy's hand-over is
 * done. Only a tick the hand-over carried is cleared, and only while the academy is marked
 * exported, so a tick is never dropped before safety took it. A re-run changes 0.
 *
 * @param tenantId - the academy (public id)
 * @param athleteIds - the guests the hand-over carried (public athlete ids)
 * @returns how many guest visits were cleared (0 with the flag off)
 */
export async function minimiseGuestVisits(
  tenantId: string,
  athleteIds: readonly string[],
): Promise<number> {
  if (athleteIds.length === 0 || !(await consentDataMinimumGate.flag())) return 0;
  const ids = athleteIds.map((id) => fromPublicId("athlete", id));
  const cleared = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ n: string }[]>(
      `WITH cleared AS (
         UPDATE guest_visits g
            SET consent_photo = false, consent_medical = false
          WHERE g.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
            AND g.athlete_id = ANY(?::uuid[])
            AND (g.consent_photo OR g.consent_medical)
            AND EXISTS (SELECT 1 FROM consent_legacy_exports e WHERE e.tenant_id = g.tenant_id)
          RETURNING 1)
       SELECT count(*)::text AS n FROM cleared`,
      [`{${ids.join(",")}}`],
    ),
  );
  const n = Number(cleared[0]?.n ?? 0);
  if (n > 0) info("guest-visit consent ticks cleared after the hand-over", { tenantId, count: n });
  return n;
}
