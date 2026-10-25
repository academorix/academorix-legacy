import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { competition, settings } from "~encore/clients";

import { authAs, idem } from "../../lib/testing";
import { applyGuardian } from "./internal";
import { HIDDEN_NAME } from "./model";
import { getOrm } from "./orm";
import { draftFor, world, type World } from "./test-world";

/*
 * Spec 057 V.26: another family sees a child's name in a fixture only as the child's effective
 * `privacy.profile.visibility` allows (strictest of guardians and academy); their own family
 * and staff always see it.
 */

let w: World;
let fixtureId: string;
let parent2: World["guardian"];

beforeAll(async () => {
  w = await world("cprv");
  // Another family on the same team: the guardian grant, a different user.
  parent2 = { ...w.guardian, userID: authAs({ tenantID: w.tenantId }).userID };
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    applyGuardian(em, w.tenantId, parent2.userID, w.u10.athletes[1]!, true),
  );
  const d = await competition.createCompetition(draftFor(w, { name: "Privacy league" }), {
    authData: w.owner,
  });
  const f = d.rounds.flatMap((r) => r.fixtures).find((x) => x.team)!;
  const ourSide = f.ourSide === "home" ? "home" : "away";
  await competition.enterFixtureResult(
    {
      idempotencyKey: idem(),
      fixtureId: f.id,
      version: f.version,
      result:
        ourSide === "home"
          ? { kind: "score", home: 2, away: 0, decider: null }
          : { kind: "score", home: 0, away: 2, decider: null },
      scorers: [
        { athleteId: w.u10.athletes[0]!, count: 1 },
        { athleteId: w.u10.athletes[1]!, count: 1 },
      ],
    },
    { authData: w.coach },
  );
  fixtureId = f.id;
});

const scorer = async (who: typeof parent2, athleteId: string) =>
  (await competition.fixture({ id: fixtureId }, { authData: who })).scorers.find(
    (s) => s.athleteId === athleteId,
  )!;

describe("fixture detail names by profile visibility", () => {
  it("default (team): a family on the same team sees the other child's name", async () => {
    expect(await scorer(w.guardian, w.u10.athletes[1]!)).toMatchObject({ name: "P1 U10Boys" });
  });

  it("private: other families see a placeholder; the child's own family and staff see the name", async () => {
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "user",
        key: "privacy.profile.visibility",
        value: "private",
      },
      { authData: parent2 },
    );
    expect(await scorer(w.guardian, w.u10.athletes[1]!)).toMatchObject({
      name: HIDDEN_NAME,
      hidden: true,
    });
    expect(await scorer(w.guardian, w.u10.athletes[0]!)).toMatchObject({ name: "P0 U10Boys" });
    expect(await scorer(parent2, w.u10.athletes[1]!)).toMatchObject({ name: "P1 U10Boys" });
    expect(await scorer(w.coach, w.u10.athletes[1]!)).toMatchObject({ name: "P1 U10Boys" });
    expect(await scorer(w.owner, w.u10.athletes[1]!)).toMatchObject({ name: "P1 U10Boys" });
  });

  it("the academy floor applies to children whose families never chose", async () => {
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "privacy.profile.visibility",
        value: "private",
      },
      { authData: w.owner },
    );
    expect(await scorer(parent2, w.u10.athletes[0]!)).toMatchObject({ hidden: true });
    expect(await scorer(w.guardian, w.u10.athletes[0]!)).toMatchObject({ name: "P0 U10Boys" });
  });
});
