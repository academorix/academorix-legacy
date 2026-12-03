import { PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { medical, notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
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
 * Owner rule (November 2026): medical is child safety and never locked by a plan or by billing.
 * While the academy is read-only a guardian still keeps the medical card current, medical staff
 * still keep the emergency plan, record an injury, its restrictions and the return-to-play
 * clearance (`safety-always`, platform/service-kit/read-only.ts SAFETY_ALWAYS), and the family hears about the
 * status change. Postponing the card prompt (a reminder, not care) stays refused with today's
 * error, and the tag never lets tenant B write tenant A's records.
 */

let w: CareWorld;
let B: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("romed");
  B = await careWorld("romedb");
  adam = w.u10.athletes[0]!;
});

const ro = (a: AuthData) => ({ authData: { ...a, tenantReadOnly: true } });
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const card = {
  allergies: [
    { name: "Peanuts", severity: "anaphylaxis", action: "Adrenaline pen in the kit bag" },
  ],
  conditions: [{ name: "Asthma", notes: "Reliever before running" }],
  medications: ["Salbutamol"],
  emergencyContacts: [{ name: "Sara Parent", relationship: "Mother", phone: "+971 50 111 2222" }],
  bloodType: "O+",
};

describe("read-only academy: medical care keeps working", () => {
  it("card, emergency plan, injury, restriction and clearance; the family hears the status", async () => {
    const v = await medical.updateMedicalCard(
      { idempotencyKey: idem(), athleteId: adam, ...card, expectedVersion: 0 },
      ro(w.guardian),
    );
    expect(v.card?.allergies[0]?.name).toBe("Peanuts");

    const p = await medical.updateMedicalProfile(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        immunisations: [],
        emergencyPlan: {
          summary: "Anaphylaxis — adrenaline pen in the kit bag",
          steps: ["Give the pen", "Call 998"],
          hospital: null,
        },
        clinicalNotes: "",
        expectedVersion: 0,
        reasonCode: "emergency",
      },
      ro(w.medic),
    );
    expect(p.view?.profile?.emergencyPlan?.summary).toMatch(/adrenaline/);

    const hurt = await medical.recordInjury(
      { idempotencyKey: idem(), athleteId: adam, label: "Ankle", occurredOn: day(-1) },
      ro(w.medic),
    );
    expect(hurt.status.status).toBe("injured");
    const injuryId = hurt.recordId!;
    expect(
      (await notifications.notifications({}, { authData: w.guardian })).items.some(
        (n) => n.kind === "injury_status" && n.athleteId === adam,
      ),
    ).toBe(true);

    const r = await medical.addInjuryEntry(
      {
        idempotencyKey: idem(),
        injuryId,
        kind: "restriction",
        body: "No contact drills",
        enteredOn: day(0),
        reasonCode: "injury_follow_up",
      },
      ro(w.medic),
    );
    expect(r.view?.injuryEntries.map((e) => e.kind)).toContain("restriction");

    const back = await medical.recordClearance(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        kind: "return_to_play",
        outcome: "cleared",
        issuedOn: day(0),
        injuryId,
      },
      ro(w.medic),
    );
    expect(back.status.status).toBe("cleared");
  });

  it("postponing the card prompt stays refused with today's read-only error", async () => {
    const e = await medical
      .postponeMedicalCardPrompt({ athleteId: adam, idempotencyKey: idem() }, ro(w.guardian))
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    expect(fields(e)).toEqual([
      { field: PLAN_STATUS_FIELD, message: "read_only" },
      { field: "code", message: "academy_read_only" },
    ]);
  });

  it("tenant isolation: read-only tenant B can't write tenant A's card or injuries", async () => {
    const kid1 = w.u10.athletes[1]!;
    expect(
      await code(
        medical.updateMedicalCard(
          { idempotencyKey: idem(), athleteId: kid1, ...card, expectedVersion: 0 },
          ro(B.guardian),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        medical.recordInjury(
          { idempotencyKey: idem(), athleteId: kid1, label: "Wrist", occurredOn: day(-1) },
          ro(B.medic),
        ),
      ),
    ).toBe("not_found");
    const theirs = await medical.medicalProfile({ athleteId: kid1 }, { authData: w.medic });
    expect(theirs.injuries).toEqual([]);
  });
});
