import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { FAKE_PORTRAIT_COST_MICROS } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { meterUnmetered } from "../services/credits.service";
import { getOrm } from "../../../database/orm";

/*
 * MD-8 sweep: a succeeded portrait whose AI-credit charge could not be written is charged later
 * at the cost the job kept, once, as the person who asked. Only jobs from the last week that
 * finished more than five minutes ago are looked at.
 */

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("mdsweep");
});

const seed = async (tenantId: string, requestedBy: string | null) => {
  const id = newPublicId("mediadayPortrait");
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO portrait_jobs (id, tenant_id, athlete_id, requested_by, status, method,
         reference_file_id, kit_file_ids, result_file_id, attempts, created_at, finished_at,
         updated_at, cost_micros)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'succeeded', 'studio-v1', ?::uuid, ARRAY[?],
         ?::uuid, 1, now() - interval '30 minutes', now() - interval '20 minutes',
         now() - interval '20 minutes', ?)`,
      [
        fromPublicId("mediadayPortrait", id),
        fromPublicId("tenant", tenantId),
        fromPublicId("athlete", newPublicId("athlete")),
        requestedBy ? fromPublicId("user", requestedBy) : null,
        fromPublicId("file", newPublicId("file")),
        newPublicId("file"),
        fromPublicId("file", newPublicId("file")),
        FAKE_PORTRAIT_COST_MICROS,
      ],
    ),
  );
  return id;
};
const credits = async (tenantId: string, id: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ credits: number | null }[]>(
      `SELECT credits FROM portrait_jobs WHERE id = ?::uuid`,
      [fromPublicId("mediadayPortrait", id)],
    );
    return r?.credits ?? null;
  });

describe("the unmetered-portrait sweep", () => {
  it("charges a succeeded, unmetered portrait once, at the cost the job kept", async () => {
    const id = await seed(w.tenantId, w.headCoach.userID);
    expect(await credits(w.tenantId, id)).toBeNull();
    const first = await meterUnmetered(50);
    expect(first.metered).toBeGreaterThanOrEqual(1);
    expect(await credits(w.tenantId, id)).toBe(4); // US$0.04 at 1 credit = US$0.01
    // Charged: a second run neither finds nor charges it again.
    await meterUnmetered(50);
    expect(await credits(w.tenantId, id)).toBe(4);
  });

  it("does not touch a job older than a week or one that finished a moment ago", async () => {
    const old = await seed(w.tenantId, w.headCoach.userID);
    const fresh = await seed(w.tenantId, w.headCoach.userID);
    const orm = await getOrm();
    await withTenant(orm, { tenantID: w.tenantId }, async (em) => {
      await em.execute(
        `UPDATE portrait_jobs SET finished_at = now() - interval '8 days' WHERE id = ?::uuid`,
        [fromPublicId("mediadayPortrait", old)],
      );
      await em.execute(`UPDATE portrait_jobs SET finished_at = now() WHERE id = ?::uuid`, [
        fromPublicId("mediadayPortrait", fresh),
      ]);
    });
    await meterUnmetered(50);
    expect(await credits(w.tenantId, old)).toBeNull();
    expect(await credits(w.tenantId, fresh)).toBeNull();
  });
});
