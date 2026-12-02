import { fromPublicId, withTenant } from "@academorix/db";
import { isAllowedPortraitProvider } from "@academorix/domain";
import { warn } from "encore.dev/log";

import { authAs } from "#lib/synthetic-auth";
import { PortraitJobRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  KIT_PURPOSE,
  REFERENCE_PURPOSE,
  RESULT_PURPOSE,
  removeFiles,
} from "../functions/portrait-files.function";
import { portraitProvider } from "../functions/provider.function";

/**
 * Delete everything Media day holds about one athlete: the provider's copy of each portrait, the
 * reference photo, kit photos and portraits (platform/files slots owned by the athlete) and the
 * job rows (their events go with them). The seam for the withdrawal row (MD-7): nothing calls it
 * yet, because the AI-portrait consent kind (MD-2) does not exist. Every step is safe to repeat,
 * and the rows go last so a failure part-way is retried instead of orphaning files.
 *
 * Media day sets (ACA-867, migration 4): the athlete's reference photos (same `portrait_reference`
 * slot, so their files go with the slot above) lose their rows, and a member of a live set is left
 * out with `consent_missing` (`mediadayWithdrawalPlan` in @academorix/domain is the pure rule). The
 * family ask stays: it is the record that the family was asked once.
 */
export async function purgeAthletePortraits(
  tenantId: string,
  athleteId: string,
): Promise<{ jobs: number }> {
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const jobs = await withTenant(orm, t, (em) =>
    em.find(PortraitJobRow, { athleteId: athleteId as never }),
  );
  const system = { authData: authAs({ tenantID: tenantId, name: "Media day" }) };
  for (const j of jobs) {
    if (!j.providerRef) continue;
    if (!isAllowedPortraitProvider(j.provider)) {
      warn("mediaday: provider copy left behind", { provider: j.provider });
      continue;
    }
    await portraitProvider(j.provider).remove(j.providerRef);
  }
  for (const purpose of [REFERENCE_PURPOSE, KIT_PURPOSE, RESULT_PURPOSE])
    await removeFiles(athleteId, purpose, undefined, system);
  await withTenant(orm, t, async (em) => {
    const ath = fromPublicId("athlete", athleteId);
    await em.execute(`DELETE FROM reference_photos WHERE athlete_id = ?::uuid`, [ath]);
    await em.execute(
      `UPDATE set_members m SET included = false, left_out_reason = 'consent_missing', job_id = NULL
         FROM team_sets s
        WHERE s.id = m.set_id AND m.athlete_id = ?::uuid AND m.included
          AND s.status IN ('preparing','making','in_review','with_families')`,
      [ath],
    );
    await em.execute(`UPDATE set_members SET job_id = NULL WHERE athlete_id = ?::uuid`, [ath]);
    await em.nativeDelete(PortraitJobRow, { athleteId: athleteId as never });
  });
  return { jobs: jobs.length };
}
