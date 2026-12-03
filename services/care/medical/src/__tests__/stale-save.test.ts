import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { medical } from "~encore/clients";

import { idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { careWorld, code, type CareWorld } from "../../../safety/src/__tests__/test-world";
import { medicalReadReasonGate } from "../modules/medical/services/read-reason-flag.service";

/*
 * ACA-4005: `care.medicalReadReason` is guarded by default in every environment. This suite reads
 * as medical staff without a picked reason because it tests access and records, not the reason
 * gate, so it runs as an operator's stored OFF (the kill switch) would; read-reason-gate.test.ts
 * pins the guarded default and the reason itself.
 */
const realReadReasonFlag = medicalReadReasonGate.flag;
beforeAll(() => {
  medicalReadReasonGate.flag = async () => false;
});
afterAll(() => {
  medicalReadReasonGate.flag = realReadReasonFlag;
});

/*
 * Two people edit one child's medical record from forms loaded at the same time. A save replaces
 * the whole document, so the second save used to drop what the first had added (an allergy, a
 * medication). Now each save names the version its form loaded and a stale one is `aborted`.
 */

let w: CareWorld;
let adam: string;

const peanuts = { name: "Peanuts", severity: "anaphylaxis", action: "Adrenaline pen in the bag" };
const bees = { name: "Bee stings", severity: "severe", action: "Antihistamine, call the parent" };
const base = {
  allergies: [peanuts],
  conditions: [{ name: "Asthma", notes: "Reliever before running" }],
  medications: ["Salbutamol"],
  emergencyContacts: [{ name: "Sara Parent", relationship: "Mother", phone: "+971 50 111 2222" }],
  bloodType: "O+",
};
const plan = { summary: "Asthma: reliever in the bag", steps: ["Sit upright"], hospital: null };

beforeAll(async () => {
  w = await careWorld("medstale");
  adam = w.u10.athletes[0]!;
});

describe("a save from a stale form", () => {
  it("card: the second editor is refused instead of dropping the first editor's allergy", async () => {
    const g = { authData: w.guardian };
    const empty = await medical.medicalCard({ athleteId: adam }, g);
    const first = await medical.updateMedicalCard(
      { idempotencyKey: idem(), athleteId: adam, ...base, expectedVersion: empty.card!.version },
      g,
    );
    // Two devices now show the same card.
    const loaded = first.card!.version;
    // Device A adds an allergy.
    const a = await medical.updateMedicalCard(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        ...base,
        allergies: [peanuts, bees],
        expectedVersion: loaded,
      },
      g,
    );
    // Device B, still showing the old card, adds a medication: refused, nothing is replaced.
    expect(
      await code(
        medical.updateMedicalCard(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            ...base,
            medications: ["Salbutamol", "Cetirizine"],
            expectedVersion: loaded,
          },
          g,
        ),
      ),
    ).toBe("aborted");
    const now = await medical.medicalCard({ athleteId: adam }, g);
    expect(now.card?.allergies.map((x) => x.name)).toEqual(["Peanuts", "Bee stings"]);
    expect(now.card?.medications).toEqual(["Salbutamol"]);
    expect(empty.card?.version).toBe(0);
    expect(loaded).toBe(1);
    expect(a.card?.version).toBe(2);
    expect(now.card?.version).toBe(2);
    // After reloading, B's change goes in on top of A's.
    const b = await medical.updateMedicalCard(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        ...base,
        allergies: [peanuts, bees],
        medications: ["Salbutamol", "Cetirizine"],
        expectedVersion: now.card!.version,
      },
      g,
    );
    expect(b.card?.allergies).toHaveLength(2);
    expect(b.card?.medications).toEqual(["Salbutamol", "Cetirizine"]);
    expect(b.card?.version).toBe(3);
  });

  it("card: a replay of the same save is not a conflict and changes nothing twice", async () => {
    const g = { authData: w.guardian };
    const cur = await medical.medicalCard({ athleteId: adam }, g);
    const req = {
      idempotencyKey: idem(),
      athleteId: adam,
      ...base,
      allergies: [peanuts, bees],
      expectedVersion: cur.card!.version,
    };
    const one = await medical.updateMedicalCard(req, g);
    const two = await medical.updateMedicalCard(req, g);
    expect(one.card?.version).toBe(cur.card!.version + 1);
    expect(two.card?.version).toBe(one.card?.version);
  });

  it("profile: a stale medic save is refused; the other medic's immunisation stays", async () => {
    const m = { authData: w.medic };
    const open = await medical.medicalProfile({ athleteId: adam }, m);
    const loaded = open.profile!.version;
    const save = (over: Record<string, unknown>, expectedVersion: number) =>
      medical.updateMedicalProfile(
        {
          idempotencyKey: idem(),
          athleteId: adam,
          immunisations: [],
          emergencyPlan: plan,
          clinicalNotes: "",
          expectedVersion,
          ...over,
        },
        m,
      );
    const a = await save(
      { immunisations: [{ name: "Tetanus", givenOn: "2022-01-10", dueOn: null }] },
      loaded,
    );
    expect(await code(save({ clinicalNotes: "Review in spring." }, loaded))).toBe("aborted");
    const now = await medical.medicalProfile({ athleteId: adam }, m);
    expect(now.profile?.immunisations.map((i) => i.name)).toEqual(["Tetanus"]);
    expect(now.profile?.clinicalNotes).toBe("");
    expect(loaded).toBe(0);
    // ACA-3500: the save answers an acknowledgement only (no reason given): no profile in it.
    expect(a.view).toBeNull();
    expect(now.profile?.version).toBe(1);
  });

  it("profile: a card sent with the profile is refused when the guardian changed the card since", async () => {
    const m = { authData: w.medic };
    const g = { authData: w.guardian };
    const open = await medical.medicalProfile({ athleteId: adam }, m);
    // The guardian removes a medication while the medic's form is open.
    const cur = await medical.medicalCard({ athleteId: adam }, g);
    await medical.updateMedicalCard(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        ...base,
        allergies: [peanuts, bees],
        medications: [],
        expectedVersion: cur.card!.version,
      },
      g,
    );
    const stale = {
      athleteId: adam,
      card: { ...base, allergies: [peanuts] },
      immunisations: [],
      emergencyPlan: plan,
      clinicalNotes: "",
      expectedVersion: open.profile!.version,
    };
    expect(
      await code(
        medical.updateMedicalProfile(
          { ...stale, idempotencyKey: idem(), expectedCardVersion: open.profile!.cardVersion },
          m,
        ),
      ),
    ).toBe("aborted");
    // A card without the version its form loaded is not accepted at all.
    expect(await code(medical.updateMedicalProfile({ ...stale, idempotencyKey: idem() }, m))).toBe(
      "invalid_argument",
    );
    const now = await medical.medicalCard({ athleteId: adam }, g);
    expect(now.card?.allergies.map((x) => x.name)).toEqual(["Peanuts", "Bee stings"]);
    expect(now.card?.medications).toEqual([]);
  });

  it("a refused save leaves no audit entry and the entry of a saved one holds no value", async () => {
    const g = { authData: w.guardian };
    const cur = await medical.medicalCard({ athleteId: adam }, g);
    const spy = vi.spyOn(auditRecorded, "publish");
    expect(
      await code(
        medical.updateMedicalCard(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            ...base,
            expectedVersion: cur.card!.version - 1,
          },
          g,
        ),
      ),
    ).toBe("aborted");
    expect(spy.mock.calls.filter(([e]) => e.action === "medical_card.updated")).toEqual([]);
    await medical.updateMedicalCard(
      { idempotencyKey: idem(), athleteId: adam, ...base, expectedVersion: cur.card!.version },
      g,
    );
    const saved = spy.mock.calls.filter(([e]) => e.action === "medical_card.updated");
    expect(saved).toHaveLength(1);
    const text = JSON.stringify(saved[0]![0]);
    for (const secret of ["Peanuts", "Asthma", "Salbutamol", "+971"])
      expect(text).not.toContain(secret);
    spy.mockRestore();
  });
});
