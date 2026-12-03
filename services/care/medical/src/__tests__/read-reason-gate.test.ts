import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { medical, safety } from "~encore/clients";

import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { onMedicalAccessed } from "../../../safety/src/modules/read_model/actions/internal.action";
import { careWorld, code, type CareWorld } from "../../../safety/src/__tests__/test-world";
import { medicalAccessed } from "../infra/topics";
import { medicalReadReasonGate } from "../modules/medical/services/read-reason-flag.service";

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
    const v = await medical.medicalProfile(
      { athleteId: adam, reasonCode: "pre_session_check", reason: "U10 at 16:30" },
      { authData: w.medic },
    );
    expect(v.access.scope).toBe("full");
    expect(v.readReason).toBe("pre_session_check");
    const viewed = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "record.viewed" && m.actor.userId === w.medic.userID);
    expect(viewed[0]?.reason).toBe(
      'Medical staff · Pre-session check · note from the reader: "U10 at 16:30" (full)',
    );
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
          medical.medicalProfile({ athleteId: adam, reasonCode: "court_order" }, { authData: who }),
        ),
      ).toBe("invalid_argument");
  });

  it("guardians are never asked; a code they send is dropped", async () => {
    flagOn();
    const g = await medical.medicalProfile(
      { athleteId: adam, reasonCode: "emergency" },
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
