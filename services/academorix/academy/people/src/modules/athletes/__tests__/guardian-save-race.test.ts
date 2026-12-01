import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { saveGuardian } from "../services/core.service";
import { GuardianRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, type TestWorld } from "../../../__tests__/testing";

/*
 * A slow first attempt of a queued import and its resume (or two imports of one family) save the
 * same guardian at the same time. Each used to find nothing and insert, so the second failed on the
 * guardian's primary key and the whole job ended failed. `saveGuardian` now holds one writer per
 * guardian: all callers succeed and one row remains.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("gsave");
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("saving one guardian at the same time", () => {
  it("never fails on the primary key: every writer succeeds and one row is kept", async () => {
    const userId = newPublicId("user");
    const orm = await getOrm();
    const g = {
      userId,
      firstName: "Dina",
      lastName: "Racer",
      email: `race.${userId}@example.test`,
      phone: null,
      isNew: true,
    };
    const save = (n: number) =>
      withTenant(orm, { tenantID: W.tenantId }, async (em) => {
        await saveGuardian(em, W.tenantId, { ...g, firstName: `Dina${n}` });
        // Keep the transaction open between the find and the commit: the old race window.
        await sleep(150);
        await em.flush();
      });
    const results = await Promise.allSettled([save(1), save(2), save(3), save(4)]);
    expect(results.map((r) => r.status)).toEqual([
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
    ]);
    const rows = await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.find(GuardianRow, { userId: userId as never }),
    );
    expect(rows).toHaveLength(1);
  }, 60_000);
});
