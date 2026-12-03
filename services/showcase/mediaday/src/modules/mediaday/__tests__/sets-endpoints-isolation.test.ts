import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, mediaday } from "~encore/clients";

import {
  gateTestOperator,
  moduleOverride,
  outcomeOf,
} from "../../../../../../platform/service-kit/testing";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { _resetModuleCache } from "../functions/authz.function";
import { getOrm } from "../../../database/orm";

/*
 * Tenant isolation of the Media day set endpoints (ACA-867 slice 2, security-tenancy-isolation-test).
 * Academy B's owner can't read, list, change, stop, start, ask about or download academy A's set;
 * a coach can't reach a set of a team they don't coach; a member of B can't touch an A athlete's
 * reference photo. Every refusal is `not_found` (no existence leak). The tenant is never a
 * parameter: it comes from each caller's AuthData. The module flag is switched on for both
 * academies for the test and put back after.
 */

let A: TestWorld;
let B: TestWorld;
let setA: string;
let setOtherBranch: string;

const idem = () => newPublicId("event");

async function seedSet(w: TestWorld, teamId: string): Promise<string> {
  const id = newPublicId("mediadaySet");
  const look = fromPublicId("mediadayLook", newPublicId("mediadayLook"));
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO look_versions (id, tenant_id, version, studio_look, pose, min_age, crest_file_id,
         crest_check, shirt_file_id, shirt_check, status, created_at)
       VALUES (?::uuid, ?::uuid, (SELECT coalesce(max(version), 0) + 1 FROM look_versions),
         'glow', 'arms_crossed', 8, ?::uuid, 'sharp', ?::uuid, 'sharp', 'superseded', now())`,
      [
        look,
        fromPublicId("tenant", w.tenantId),
        fromPublicId("file", newPublicId("file")),
        fromPublicId("file", newPublicId("file")),
      ],
    );
    await em.execute(
      `INSERT INTO team_sets (id, tenant_id, team_id, look_version_id, pose, status, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'arms_crossed', 'preparing', now(), now())`,
      [
        fromPublicId("mediadaySet", id),
        fromPublicId("tenant", w.tenantId),
        fromPublicId("team", teamId),
        look,
      ],
    );
  });
  return id;
}

async function moduleOn(w: TestWorld, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(w.tenantId, "mediaday", value), {
    authData: gateTestOperator,
  });
  _resetModuleCache();
}

beforeAll(async () => {
  A = await buildTestWorld("mdsetA");
  B = await buildTestWorld("mdsetB");
  await moduleOn(A, true);
  await moduleOn(B, true);
  setA = await seedSet(A, A.teams.u10.id);
  setOtherBranch = await seedSet(A, A.teams.u10b.id);
});

afterAll(async () => {
  await moduleOn(A, null);
  await moduleOn(B, null);
});

describe("Media day set endpoints: tenant isolation", () => {
  it("lets academy A's owner read its own set (the control)", async () => {
    expect(await outcomeOf(mediaday.getSet({ id: setA }, { authData: A.owner }))).toBe("ok");
  });

  it("answers not_found to academy B for every set route on A's set", async () => {
    const b = { authData: B.owner };
    const NF = "mediaday_set_not_found";
    expect(await outcomeOf(mediaday.getSet({ id: setA }, b))).toBe(NF);
    expect(
      await outcomeOf(
        mediaday.setMemberIncluded(
          { idempotencyKey: idem(), id: setA, athleteId: newPublicId("athlete"), included: false },
          b,
        ),
      ),
    ).toBe(NF);
    expect(await outcomeOf(mediaday.askFamilies({ idempotencyKey: idem(), id: setA }, b))).toBe(NF);
    expect(await outcomeOf(mediaday.startSet({ idempotencyKey: idem(), id: setA }, b))).toBe(NF);
    expect(await outcomeOf(mediaday.stopSet({ idempotencyKey: idem(), id: setA }, b))).toBe(NF);
    expect(
      await outcomeOf(mediaday.sendSetToFamilies({ idempotencyKey: idem(), id: setA }, b)),
    ).toBe(NF);
    expect(await outcomeOf(mediaday.downloadSet({ idempotencyKey: idem(), id: setA }, b))).toBe(NF);
  });

  it("never lists another academy's sets", async () => {
    const { sets } = await mediaday.listSets({}, { authData: B.owner });
    expect(sets.map((s) => s.id)).not.toContain(setA);
    const own = await mediaday.listSets({}, { authData: A.owner });
    expect(own.sets.map((s) => s.id)).toContain(setA);
  });

  it("keeps a coach to their own teams: another branch's set is not found", async () => {
    expect(await outcomeOf(mediaday.getSet({ id: setA }, { authData: A.coach }))).toBe("ok");
    expect(await outcomeOf(mediaday.getSet({ id: setOtherBranch }, { authData: A.coach }))).toBe(
      "mediaday_set_not_found",
    );
  });

  it("refuses a team of another academy when creating a set", async () => {
    expect(
      await outcomeOf(
        mediaday.createSet(
          { idempotencyKey: idem(), teamId: A.teams.u12.id },
          { authData: B.owner },
        ),
      ),
    ).toBe("mediaday_team_not_found");
  });

  it("hides another academy's athlete from the family reference photo routes", async () => {
    const guardian = B.guardianAuth(newPublicId("user"));
    expect(
      await outcomeOf(
        mediaday.removeFamilyReferencePhoto(
          { idempotencyKey: idem(), athleteId: newPublicId("athlete") },
          { authData: guardian },
        ),
      ),
    ).toBe("mediaday_athlete_not_found");
  });
});
