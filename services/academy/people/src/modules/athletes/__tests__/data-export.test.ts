import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * Settings → Data & privacy → Data export (DSAR): one athlete's people data for the academy's
 * data controller only, with medical notes and history, document numbers masked; another
 * academy gets not_found.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let W: TestWorld;
let other: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("dsar");
  other = await buildTestWorld("dsar2");
});

describe("athlete data export", () => {
  it("returns the record, enrollments, guardians, consents, masked documents and history", async () => {
    const r = await people.createAthlete(
      draft(W.teams.u10.id, {
        athlete: {
          firstName: "Tariq",
          lastName: "Haddad",
          dateOfBirth: "2017-03-02",
          gender: "male",
          medicalNotes: "Asthma — inhaler in bag",
        },
        documents: [
          {
            type: "passport",
            number: "A1234 1937",
            issuedOn: "2024-01-10",
            expiresOn: "2030-01-09",
          },
        ],
      }) as never,
      { authData: W.frontDesk },
    );
    const x = await people.athleteDataExport(
      { id: r.athlete.id, idempotencyKey: idem() },
      { authData: W.owner },
    );
    expect(x.athlete).toMatchObject({ id: r.athlete.id, medicalNotes: "Asthma — inhaler in bag" });
    expect(x.enrollments.map((e) => e.team.id)).toEqual([W.teams.u10.id]);
    expect(x.guardians.map((g) => `${g.user.firstName} ${g.user.lastName}`)).toEqual([
      "Mona Nasser",
    ]);
    expect(x.guardians[0]!.user.email).toContain("@example.com");
    expect(x.documents).toHaveLength(1);
    expect(JSON.stringify(x.documents)).not.toContain("A1234 1937");
    expect(x.timeline.length).toBeGreaterThan(0);
    expect(Date.parse(x.generatedAt)).not.toBeNaN();
    // ADR 0046: the document names the region the academy holds it in.
    expect(x.dataRegion).toBe("uae");
  });

  it("is the data controller's: front desk and coaches are refused; another academy gets not_found", async () => {
    const r = await people.createAthlete(draft(W.teams.u10.id) as never, {
      authData: W.frontDesk,
    });
    for (const who of [W.frontDesk, W.coach])
      expect(
        await code(
          people.athleteDataExport({ id: r.athlete.id, idempotencyKey: idem() }, { authData: who }),
        ),
      ).toBe("permission_denied");
    expect(
      await code(
        people.athleteDataExport(
          { id: r.athlete.id, idempotencyKey: idem() },
          { authData: other.owner },
        ),
      ),
    ).toBe("not_found");
  });
});
