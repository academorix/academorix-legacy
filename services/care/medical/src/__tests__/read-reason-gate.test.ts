import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, medical, safety } from "~encore/clients";

import { gateTestOperator, idem } from "#lib/testing";

import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { onMedicalAccessed } from "../../../safety/src/modules/read_model/actions/internal.action";
import { careWorld, code, type CareWorld } from "../../../safety/src/__tests__/test-world";
import { medicalAccessed } from "../infra/topics";
import {
  MEDICAL_READ_REASON_FLAG,
  medicalReadReasonGate,
} from "../modules/medical/services/read-reason-flag.service";

/*
 * ACA-3500 (HIGH: medical data, flag `care.medicalReadReason`): medical staff opening someone else's
 * child's profile name a listed reason; with the flag on, a read without one is refused before
 * anything is read or logged. The family's Who viewed carries the server's words for the reason.
 */

let w: CareWorld;
let adam: string;
const realFlag = medicalReadReasonGate.flag;

beforeAll(async () => {
  w = await careWorld("mrr");
  adam = w.u10.athletes[0]!;
});

afterEach(() => {
  medicalReadReasonGate.flag = realFlag;
  vi.restoreAllMocks();
});

const flagOn = () => {
  medicalReadReasonGate.flag = async () => true;
};

describe("the medical read reason (ACA-3500)", () => {
  it("flag on: a medic's read without a reason is refused, and nothing is logged", async () => {
    flagOn();
    const audits = vi.spyOn(auditRecorded, "publish");
    const accessed = vi.spyOn(medicalAccessed, "publish");
    expect(await code(medical.medicalProfile({ athleteId: adam }, { authData: w.medic }))).toBe(
      "failed_precondition",
    );
    expect(
      audits.mock.calls.some(
        ([m]) => m.action === "record.viewed" && m.actor.userId === w.medic.userID,
      ),
    ).toBe(false);
    expect(accessed).not.toHaveBeenCalled();
  });

  it("flag on: a picked reason opens the profile and reaches the family's Who viewed", async () => {
    flagOn();
    const audits = vi.spyOn(auditRecorded, "publish");
    const accessed = vi.spyOn(medicalAccessed, "publish");
    // ACA-4042: a GET read takes the listed reasonKind only; no free-text note rides in the query.
    const v = await medical.medicalProfile(
      { athleteId: adam, reasonKind: "pre_session_check" },
      { authData: w.medic },
    );
    expect(v.access.scope).toBe("full");
    expect(v.readReason).toBe("pre_session_check");
    const viewed = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "record.viewed" && m.actor.userId === w.medic.userID);
    expect(viewed[0]?.reason).toBe("Medical staff · Pre-session check (full)");
    const msg = accessed.mock.calls.map(([m]) => m).find((m) => m.actorUserId === w.medic.userID)!;
    expect(msg.reason).toMatch(/^Medical staff · Pre-session check/);
    await onMedicalAccessed(msg);
    const log = await safety.accessLog({ athleteId: adam }, { authData: w.guardian });
    expect(
      log.entries.some(
        (e) =>
          e.actorUserId === w.medic.userID && e.reason.startsWith("Medical staff · Pre-session"),
      ),
    ).toBe(true);
  });

  it("a code that is not listed is refused for everyone, flag on or off", async () => {
    for (const who of [w.medic, w.guardian])
      expect(
        await code(
          medical.medicalProfile({ athleteId: adam, reasonKind: "court_order" }, { authData: who }),
        ),
      ).toBe("invalid_argument");
  });

  it("guardians are never asked; a code they send is dropped", async () => {
    flagOn();
    const g = await medical.medicalProfile(
      { athleteId: adam, reasonKind: "emergency" },
      { authData: w.guardian },
    );
    expect(g.access.scope).toBe("full");
    expect(g.readReason).toBeNull();
  });

  it("flag off: a medic's read without a reason is answered as before", async () => {
    medicalReadReasonGate.flag = async () => false;
    const v = await medical.medicalProfile({ athleteId: adam }, { authData: w.medic });
    expect(v.access.scope).toBe("full");
    expect(v.readReason).toBeNull();
  });
});

/** What a medic's run published as `record.viewed` (the chain) and to the family's log. */
function medicReads(
  audits: { mock: { calls: [{ action: string; actor: { userId: string } }][] } },
  accessed: { mock: { calls: unknown[][] } },
) {
  return {
    viewed: audits.mock.calls.filter(
      ([m]) => m.action === "record.viewed" && m.actor.userId === w.medic.userID,
    ).length,
    accessed: accessed.mock.calls.length,
  };
}

describe("the medical CARD read carries the reason too (ACA-3500 blocker, ACA-3960)", () => {
  for (const [name, flag] of [
    ["flag on", async () => true],
    // Fail closed: a flag store that cannot be read asks for the reason.
    [
      "flag unreadable",
      async () => {
        throw new Error("config unreachable");
      },
    ],
  ] as const)
    it(`${name}: a medic's card read without a reason is refused, nothing read or logged`, async () => {
      medicalReadReasonGate.flag = flag;
      const audits = vi.spyOn(auditRecorded, "publish");
      const accessed = vi.spyOn(medicalAccessed, "publish");
      expect(await code(medical.medicalCard({ athleteId: adam }, { authData: w.medic }))).toBe(
        "failed_precondition",
      );
      expect(medicReads(audits as never, accessed)).toEqual({ viewed: 0, accessed: 0 });
    });

  it("with a picked reason the card opens, is audited with it, and shows in Who viewed", async () => {
    flagOn();
    const audits = vi.spyOn(auditRecorded, "publish");
    const accessed = vi.spyOn(medicalAccessed, "publish");
    const v = await medical.medicalCard(
      { athleteId: adam, reasonKind: "emergency" },
      { authData: w.medic },
    );
    expect(v.access.allowed).toBe(true);
    expect(v.card).not.toBeNull();
    expect(v.readReason).toBe("emergency");
    const viewed = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "record.viewed" && m.actor.userId === w.medic.userID);
    expect(viewed.map((m) => [m.target.type, m.reason])).toEqual([
      ["medical_card", "Medical staff · Emergency (full)"],
    ]);
    const msg = accessed.mock.calls.map(([m]) => m).find((m) => m.actorUserId === w.medic.userID)!;
    expect(msg.reason).toBe("Medical staff · Emergency");
    await onMedicalAccessed(msg);
    const log = await safety.accessLog({ athleteId: adam }, { authData: w.guardian });
    expect(
      log.entries.some(
        (e) => e.actorUserId === w.medic.userID && e.reason === "Medical staff · Emergency",
      ),
    ).toBe(true);
  });

  it("guardians are never asked on the card; an unlisted code is refused for everyone", async () => {
    flagOn();
    const g = await medical.medicalCard({ athleteId: adam }, { authData: w.guardian });
    expect(g.access.allowed).toBe(true);
    expect(g.readReason).toBeNull();
    for (const who of [w.medic, w.guardian])
      expect(
        await code(
          medical.medicalCard({ athleteId: adam, reasonKind: "court_order" }, { authData: who }),
        ),
      ).toBe("invalid_argument");
  });

  it("flag off: a medic's card read without a reason is answered and logged as before", async () => {
    medicalReadReasonGate.flag = async () => false;
    const v = await medical.medicalCard({ athleteId: adam }, { authData: w.medic });
    expect(v.card).not.toBeNull();
    expect(v.readReason).toBeNull();
  });
});

describe("a medical write is never a reasonless read (ACA-3500 rule-4 review)", () => {
  it("without a reason a write answers ids and status words only, and logs no read", async () => {
    flagOn();
    const audits = vi.spyOn(auditRecorded, "publish");
    const accessed = vi.spyOn(medicalAccessed, "publish");
    const hurt = await medical.recordInjury(
      { idempotencyKey: idem(), athleteId: adam, label: "Shin splints", occurredOn: "2026-11-30" },
      { authData: w.medic },
    );
    expect(hurt.view).toBeNull();
    expect(hurt.recordId).toMatch(/^inj/);
    expect(JSON.stringify(hurt)).not.toMatch(/shin/i);
    const entry = await medical.addInjuryEntry(
      {
        idempotencyKey: idem(),
        injuryId: hurt.recordId!,
        kind: "restriction",
        body: "No sprints this week",
        enteredOn: "2026-12-01",
      },
      { authData: w.medic },
    );
    expect(entry.view).toBeNull();
    expect(medicReads(audits as never, accessed)).toEqual({ viewed: 0, accessed: 0 });
  });

  it("a no-op resave (and its replay) is still no read; with a reason the profile comes back logged", async () => {
    flagOn();
    const open = await medical.medicalProfile(
      { athleteId: adam, reasonKind: "clearance_review" },
      { authData: w.medic },
    );
    const p = open.profile!;
    const audits = vi.spyOn(auditRecorded, "publish");
    const accessed = vi.spyOn(medicalAccessed, "publish");
    const same = {
      idempotencyKey: idem(),
      athleteId: adam,
      immunisations: [...p.immunisations],
      emergencyPlan: p.emergencyPlan,
      clinicalNotes: p.clinicalNotes,
      expectedVersion: p.version,
    };
    const first = await medical.updateMedicalProfile(same, { authData: w.medic });
    const replay = await medical.updateMedicalProfile(same, { authData: w.medic });
    expect([first.view, replay.view]).toEqual([null, null]);
    expect(medicReads(audits as never, accessed)).toEqual({ viewed: 0, accessed: 0 });

    const withReason = await medical.updateMedicalProfile(
      {
        ...same,
        idempotencyKey: idem(),
        expectedVersion: p.version + 1,
        reasonKind: "clearance_review",
      },
      { authData: w.medic },
    );
    expect(withReason.view?.profile).not.toBeNull();
    expect(withReason.view?.readReason).toBe("clearance_review");
    const viewed = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "record.viewed" && m.actor.userId === w.medic.userID);
    expect(viewed.map((m) => m.reason)).toEqual(["Medical staff · Clearance review (full)"]);
  });

  it("an unlisted reason on a write is refused before anything is written", async () => {
    expect(
      await code(
        medical.recordInjury(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            label: "Never written",
            occurredOn: "2026-11-30",
            reasonKind: "court_order",
          },
          { authData: w.medic },
        ),
      ),
    ).toBe("invalid_argument");
    const after = await medical.medicalProfile(
      { athleteId: adam, reasonKind: "injury_follow_up" },
      { authData: w.medic },
    );
    expect(after.injuries.some((i) => i.label === "Never written")).toBe(false);
  });
});

describe("guarded by default in every environment (ACA-4005)", () => {
  /** The global row as an operator sets it: false is the kill switch, null removes the row. */
  const setGlobal = (value: boolean | null) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "global",
        key: MEDICAL_READ_REASON_FLAG,
        value,
        reason: "ACA-4005 read reason default test",
      },
      { authData: gateTestOperator },
    );
  const reasonlessReads = async () => [
    await code(medical.medicalProfile({ athleteId: adam }, { authData: w.medic })),
    await code(medical.medicalCard({ athleteId: adam }, { authData: w.medic })),
  ];

  it("no stored row asks the medic for a reason; only a stored OFF row lets a read through", async () => {
    medicalReadReasonGate.flag = realFlag; // the real store, no test switch
    await setGlobal(null);
    expect(await reasonlessReads()).toEqual(["failed_precondition", "failed_precondition"]);
    try {
      await setGlobal(false);
      expect(await reasonlessReads()).toEqual(["ok", "ok"]);
    } finally {
      await setGlobal(null);
    }
    expect(await reasonlessReads()).toEqual(["failed_precondition", "failed_precondition"]);
  });
});
