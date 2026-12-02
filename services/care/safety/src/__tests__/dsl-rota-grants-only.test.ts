/**
 * @file dsl-rota-grants-only.test.ts
 * @description Encore suite for ACA-3090 (CTO ruling 2 Dec): the safeguarding lead rota is derived
 * from iam's `dsl` grants only. Written for box 1 (`encore test`); not run on box 2.
 *
 *   safety's generated client has no `syncDslRota` and no other endpoint that takes rota members ·
 *   a person put on the rota without a `dsl` grant (only the test-only seed can do that now) is
 *   taken off by the grants check, while the real root lead (Dana, a `dsl` grant in iam) stays ·
 *   an emptied rota is put back from the grants by the same check.
 *
 * Purpose: the behavioural half of "no production endpoint can write the rota" (the static half is
 * dsl-rota-write-surface.test.ts).
 * Boundary: test-only; the care test world's made-up academy. Ids only.
 * Runtime: `encore test` (safety, iam, tenancy, scheduling).
 * Governing contract: Linear ACA-3090 (refs ACA-3088).
 */
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { checkRotaFor } from "../modules/dsl_rota/actions/dsl-rota-check";
import { seedDslRota } from "./dsl-rota-seed";
import { careWorld, type CareWorld } from "./test-world";

let w: CareWorld;

const rota = async () =>
  (await safety.dslRotaMembers({ authData: w.owner })).userIds.slice().sort();

beforeAll(async () => {
  w = await careWorld("rotagrants");
});

describe("the safeguarding lead rota comes from grants only (ACA-3090)", () => {
  it("safety's client has no endpoint that writes rota members", () => {
    const client = safety as unknown as Record<string, unknown>;
    expect(client.syncDslRota).toBeUndefined();
    // The rota endpoints left: the read, the grants check (+ cron) and the delivery monitor; none
    // takes a member list (sync / set / save / add / replace).
    const rotaEndpoints = Object.keys(client).filter((k) => /rota/i.test(k));
    for (const k of ["dslRotaMembers", "dslRotaCheck", "dslRotaCheckCron"])
      expect(rotaEndpoints).toContain(k);
    expect(
      rotaEndpoints.filter((k) => /(?:sync|set|save|add|put|replace|write|update)/i.test(k)),
    ).toEqual([]);
  });

  it("someone on the rota without a dsl grant is taken off by the grants; the real lead stays", async () => {
    const stranger = newPublicId("user");
    await seedDslRota(w.tenantId, [
      { userId: w.dsl.userID, name: "Dana DSL" },
      { userId: stranger, name: "Not A Lead" },
    ]);
    expect(await rota()).toContain(stranger);

    const repaired = await checkRotaFor(w.tenantId);

    expect(repaired.remove).toEqual([stranger]);
    expect(repaired.add).toEqual([]);
    expect(await rota()).toEqual([w.dsl.userID]);
  });

  it("an emptied rota is put back from the grants", async () => {
    await seedDslRota(w.tenantId, []);
    expect(await rota()).toEqual([]);

    const repaired = await checkRotaFor(w.tenantId);

    expect(repaired.add).toEqual([w.dsl.userID]);
    expect(await rota()).toEqual([w.dsl.userID]);
  });
});
