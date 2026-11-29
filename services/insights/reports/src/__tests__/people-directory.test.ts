import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { RptPersonRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * The staff directory read model is keyed by (tenant, user), as migration 2 made it: one person who works in two
 * academies has one row in each, and each academy sees and keeps only its own.
 */

describe("reports staff directory", () => {
  it("the same user in two academies has two rows, each academy sees only its own", async () => {
    const orm = await getOrm();
    const user = newPublicId("user");
    const academyA = newPublicId("tenant");
    const academyB = newPublicId("tenant");
    for (const [tenantId, name] of [
      [academyA, "Sam at Academy A"],
      [academyB, "Sam at Academy B"],
    ] as const)
      await withTenant(orm, { tenantID: tenantId }, async (em) => {
        em.create(RptPersonRow, {
          userId: user as never,
          tenantId: tenantId as never,
          name,
          email: "sam@example.test",
          updatedAt: new Date(),
        });
        await em.flush();
      });

    const seenBy = (tenantId: string) =>
      withTenant(orm, { tenantID: tenantId }, (em) =>
        em.find(RptPersonRow, { userId: user as never }),
      );
    expect((await seenBy(academyA)).map((r) => r.name)).toEqual(["Sam at Academy A"]);
    expect((await seenBy(academyB)).map((r) => r.name)).toEqual(["Sam at Academy B"]);
    // A second save of the same user in academy A updates its row, it does not add one (the key is tenant and user).
    await withTenant(orm, { tenantID: academyA }, async (em) => {
      const own = await em.findOneOrFail(RptPersonRow, { userId: user as never });
      own.name = "Sam, renamed at Academy A";
      await em.flush();
    });
    expect((await seenBy(academyA)).map((r) => r.name)).toEqual(["Sam, renamed at Academy A"]);
    expect((await seenBy(academyB)).map((r) => r.name)).toEqual(["Sam at Academy B"]);
  });
});
