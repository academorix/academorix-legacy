import { beforeAll, describe, expect, it } from "vitest";
import { medical } from "~encore/clients";

import { idem } from "../../lib/testing";
import { careWorld, type CareWorld } from "../safety/test-world";

/*
 * Spec 057 V.30, the account export's medical part: the guardian's child as the family sees it
 * (card, immunisations, plan), never clinical notes, and never another family's child.
 */

let w: CareWorld;
let adam: string;

beforeAll(async () => {
  w = await careWorld("medx");
  adam = w.u10.athletes[0]!;
  await medical.updateMedicalCard(
    {
      idempotencyKey: idem(),
      athleteId: adam,
      allergies: [{ name: "Peanuts", severity: "severe", action: "Pen in the bag" }],
      conditions: [],
      medications: [],
      emergencyContacts: [
        { name: "Sara Parent", relationship: "Mother", phone: "+971 50 111 2222" },
      ],
      bloodType: null,
    },
    { authData: w.guardian },
  );
  await medical.updateMedicalProfile(
    {
      idempotencyKey: idem(),
      athleteId: adam,
      immunisations: [{ name: "Tetanus", givenOn: "2022-01-10", dueOn: null }],
      emergencyPlan: null,
      clinicalNotes: "Clinical only: never exported.",
    },
    { authData: w.medic },
  );
});

describe("medical account export", () => {
  it("exports the guardian's child without clinical notes", async () => {
    const out = await medical.accountExportInternal({
      tenantId: w.tenantId,
      userId: w.guardian.userID,
      exportId: idem(),
      athleteIds: [adam],
    });
    expect(out.athletes).toHaveLength(1);
    const x = out.athletes[0]!;
    expect(x.athleteId).toBe(adam);
    expect(x.profile?.card.allergies[0]?.name).toBe("Peanuts");
    expect(x.profile?.immunisations[0]?.name).toBe("Tetanus");
    expect(JSON.stringify(out)).not.toMatch(/Clinical only/);
    expect(x.profile).not.toHaveProperty("clinicalNotes");
  });

  it("skips a child the member doesn't guard", async () => {
    const out = await medical.accountExportInternal({
      tenantId: w.tenantId,
      userId: w.otherGuardian.userID,
      exportId: idem(),
      athleteIds: [adam],
    });
    expect(out.athletes).toEqual([]);
  });
});
