import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { medical } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { careWorld, code, type CareWorld } from "../../../../../safety/src/__tests__/test-world";
import { CardPromptRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/* J3: the first-sign-in medical-card prompt — once per child, "later" returns, no import. */

let A: CareWorld;
let B: CareWorld;
let adam: string;

beforeAll(async () => {
  A = await careWorld("mpa");
  B = await careWorld("mpb");
  adam = A.u10.athletes[0]!;
});

afterEach(() => vi.useRealTimers());

const due = async (who: CareWorld["guardian"]) =>
  (await medical.medicalCardPrompts({ authData: who })).prompts;

const card = {
  allergies: [],
  conditions: [],
  medications: [],
  emergencyContacts: [{ name: "Sara Parent", relationship: "Mother", phone: "+971500000000" }],
  bloodType: null,
};

describe("medical card prompt", () => {
  it("is due for the child's guardian only, never for staff or another family", async () => {
    expect((await due(A.guardian)).map((p) => [p.athleteId, p.reason])).toEqual([[adam, "first"]]);
    expect(await due(A.otherGuardian)).not.toContainEqual(
      expect.objectContaining({ athleteId: adam }),
    );
    expect(await due(A.owner)).toEqual([]);
    expect(await due(A.medic)).toEqual([]);
  });

  it("later hides it, then it returns as a reminder a week on", async () => {
    const r = await medical.postponeMedicalCardPrompt(
      { athleteId: adam, idempotencyKey: idem() },
      { authData: A.guardian },
    );
    expect(new Date(r.remindAt).getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    expect(await due(A.guardian)).toEqual([]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 8 * 86_400_000));
    expect((await due(A.guardian)).map((p) => p.reason)).toEqual(["reminder"]);
  });

  it("only a guardian of the child can postpone it; tenant B sees not_found", async () => {
    for (const who of [A.otherGuardian, A.owner, B.guardian])
      expect(
        await code(
          medical.postponeMedicalCardPrompt(
            { athleteId: adam, idempotencyKey: idem() },
            { authData: who },
          ),
        ),
      ).toBe("not_found");
  });

  it("saving the card answers it for good and records only the fact and the time", async () => {
    await medical.updateMedicalCard(
      { athleteId: adam, idempotencyKey: idem(), ...card, expectedVersion: 0 },
      { authData: A.guardian },
    );
    expect(await due(A.guardian)).toEqual([]);
    expect(
      await code(
        medical.postponeMedicalCardPrompt(
          { athleteId: adam, idempotencyKey: idem() },
          { authData: A.guardian },
        ),
      ),
    ).toBe("failed_precondition");
    const rows = await withTenant(await getOrm(), A.owner, (em) => em.find(CardPromptRow, {}));
    expect(rows.map((x) => [x.athleteId, x.state, x.remindAt])).toEqual([
      [adam, "confirmed", null],
    ]);
  });

  it("isolation: tenant B has no prompts and cannot see A's rows", async () => {
    expect(await due(B.guardian)).not.toContainEqual(expect.objectContaining({ athleteId: adam }));
    expect(await withTenant(await getOrm(), B.owner, (em) => em.find(CardPromptRow, {}))).toEqual(
      [],
    );
  });
});
