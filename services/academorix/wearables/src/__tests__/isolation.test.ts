import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { wearables } from "~encore/clients";

import { idem } from "#lib/testing";
import { setFootbarFetchForTests } from "../modules/wearables/services/footbar-config.service";
import { ConnectionRow, SessionRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { consentGiverFixture } from "../contracts/testing/test-fixtures";
import { fakeFootbar, wearablesWorld, type WearablesWorld } from "../contracts/testing/test-world";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: WearablesWorld;
let B: WearablesWorld;
let sessionA: string;

/*
 * Tenant A's athlete is a child: under the from-18 rule (ACA-2674, pinned on for this file) their
 * guardian connects Footbar. The link is live, with sessions imported, before tenant B tries it.
 */
const consentGiver = consentGiverFixture();

beforeAll(async () => {
  consentGiver.pin();
  setFootbarFetchForTests(fakeFootbar().fetch);
  A = await wearablesWorld("wia");
  B = await wearablesWorld("wib");
  await consentGiver.connectAs(A, consentGiver.guardianOf(A), "c");
  const orm = await getOrm();
  sessionA = await withTenant(
    orm,
    { tenantID: A.tenantId },
    async (em) => (await em.findOneOrFail(SessionRow, {})).id,
  );
});
afterAll(() => {
  setFootbarFetchForTests(null);
  consentGiver.restore();
});

describe("wearables isolation", () => {
  it("list: tenant B sees none of A's sessions", async () => {
    expect(
      await code(wearables.wearableSessions({ athleteId: A.athleteId }, { authData: B.owner })),
    ).toBe("not_found");
    expect(
      await code(wearables.wearableSessions({ teamId: A.teamId }, { authData: B.owner })),
    ).toBe("not_found");
  });

  it("get / update / delete: B on A's records is not_found", async () => {
    expect(await code(wearables.wearableSession({ id: sessionA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(wearables.footbarStatus({ athleteId: A.athleteId }, { authData: B.owner })),
    ).toBe("not_found");
    expect(
      await code(wearables.quoteEpts({ wearableSessionId: sessionA }, { authData: B.owner })),
    ).toBe("not_found");
    expect(
      await code(
        wearables.disconnectFootbar(
          { idempotencyKey: idem(), athleteId: A.athleteId, keepImported: false },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      (await wearables.footbarStatus({ athleteId: A.athleteId }, { authData: A.owner })).status,
    ).toBe("connected");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "connections",
      "wearable_sessions",
      "athlete_placements",
      "data_consents",
      "epts_requests",
    ])
      expect({
        table: t,
        n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n,
      }).toEqual({ table: t, n: 0 });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(ConnectionRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
