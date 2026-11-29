import { beforeAll, describe, expect, it } from "vitest";
import { medical } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { careWorld, code, type CareWorld } from "../../../safety/src/__tests__/test-world";
import { CardRow, ClearanceRow, InjuryRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

let A: CareWorld;
let B: CareWorld;
let adam: string;

beforeAll(async () => {
  A = await careWorld("mda");
  B = await careWorld("mdb");
  adam = A.u10.athletes[0]!;
  await medical.recordInjury(
    { idempotencyKey: idem(), athleteId: adam, label: "Knee", occurredOn: "2026-01-02" },
    { authData: A.medic },
  );
});

describe("medical isolation", () => {
  it("list: tenant B's roster has none of A's athletes", async () => {
    const r = await medical.medicalRoster({}, { authData: B.medic });
    expect(r.rows.map((x) => x.athleteId)).not.toContain(adam);
  });

  it("get / update: B on A's athlete is not_found", async () => {
    expect(await code(medical.medicalProfile({ athleteId: adam }, { authData: B.medic }))).toBe(
      "not_found",
    );
    expect(await code(medical.medicalCard({ athleteId: adam }, { authData: B.guardian }))).toBe(
      "not_found",
    );
    expect(
      await code(
        medical.recordInjury(
          { idempotencyKey: idem(), athleteId: adam, label: "Wrist", occurredOn: "2026-01-02" },
          { authData: B.medic },
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "cards",
      "profiles",
      "clinical_notes",
      "injuries",
      "injury_entries",
      "clearances",
      "clearance_reminders",
      "card_prompts",
    ])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(CardRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(InjuryRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(ClearanceRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
