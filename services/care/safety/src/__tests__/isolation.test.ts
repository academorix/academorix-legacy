import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { AthleteRow, CaseRow, IncidentRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { careWorld, code, type CareWorld } from "./test-world";

let A: CareWorld;
let B: CareWorld;
let adam: string;
let incidentId: string;
let personId: string;

beforeAll(async () => {
  A = await careWorld("sfa");
  B = await careWorld("sfb");
  adam = A.u10.athletes[0]!;
  personId = (
    await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        name: "Aunt Mona",
        relationship: "relative",
        phone: null,
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      { authData: A.guardian },
    )
  ).id;
  incidentId = (
    await safety.reportIncident(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        eventId: null,
        kind: "illness",
        occurredAt: new Date(Date.now() - 60_000).toISOString(),
        location: "Pitch 1",
        bodyPart: null,
        description: "Felt sick after the warm-up, sat out the session.",
        firstAidGiven: "Water, rest",
        suspectedConcussion: false,
        outcome: "Collected by mum",
      },
      { authData: A.headCoach },
    )
  ).id;
  await safety.raiseConcern(
    {
      idempotencyKey: idem(),
      athleteId: adam,
      category: "welfare",
      severity: "medium",
      summary: "Mentioned not eating breakfast most days this week.",
    },
    { authData: A.headCoach },
  );
});

describe("safety isolation", () => {
  it("list: tenant B's boards have none of A's records", async () => {
    const inc = await safety.adminIncidents({ authData: B.owner });
    expect(inc.incidents.map((i) => i.id)).not.toContain(incidentId);
    const q = await safety.safeguardingCases({ authData: B.dsl });
    expect(q.queue).toHaveLength(0);
    const consent = await safety.consentReport({ authData: B.owner });
    expect(consent.rows.map((r) => r.athleteId)).not.toContain(adam);
  });

  it("get / update / delete: B on A's records is not_found", async () => {
    expect(await code(safety.incident({ id: incidentId }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(await code(safety.pickupOverview({ athleteId: adam }, { authData: B.guardian }))).toBe(
      "not_found",
    );
    expect(
      await code(
        safety.signOffIncident(
          { idempotencyKey: idem(), incidentId, agreed: true, comment: null },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        safety.revokePickupPerson(
          { idempotencyKey: idem(), id: personId },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
    const aCase = (await safety.safeguardingCases({ authData: A.dsl })).queue[0]!.id;
    expect(await code(safety.safeguardingCase({ id: aCase }, { authData: B.dsl }))).toBe(
      "not_found",
    );
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "athletes",
      "pickup_authorisations",
      "incidents",
      "safeguarding_cases",
      "access_log",
      "consents",
    ])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(AthleteRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(IncidentRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(CaseRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
