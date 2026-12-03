import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { medical } from "~encore/clients";

import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { careWorld, type CareWorld } from "../../../safety/src/__tests__/test-world";
import { readOpenings } from "../infra/cache";
import { medicalAccessed } from "../infra/topics";
import { openingKey } from "../modules/medical/functions/family-line.function";

/*
 * ACA-3500 (f3, HIGH: medical data): the card screen re-reads every 60 s. The audit chain keeps
 * `record.viewed` for EVERY read; the family's "Who viewed" line is written once per viewer, per
 * card, per opening. Encore suite (the cache and the topics are Encore's): Lukas's test box.
 */

let w: CareWorld;
let kid: string;

beforeAll(async () => {
  w = await careWorld("wvd");
  kid = w.u10.athletes[1]!;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Who viewed is one line per opening (ACA-3500 f3)", () => {
  it("5 refreshes in one opening: 5 record.viewed, 1 family line; a new opening adds a line", async () => {
    const audits = vi.spyOn(auditRecorded, "publish");
    const accessed = vi.spyOn(medicalAccessed, "publish");
    const readCard = () =>
      medical.medicalCard({ athleteId: kid, reasonCode: "emergency" }, { authData: w.medic });
    const counts = () => [
      audits.mock.calls.filter(
        ([m]) =>
          m.action === "record.viewed" &&
          m.actor.userId === w.medic.userID &&
          m.target.type === "medical_card" &&
          m.target.id === kid,
      ).length,
      accessed.mock.calls.filter(([m]) => m.actorUserId === w.medic.userID && m.athleteId === kid)
        .length,
    ];

    for (let i = 0; i < 5; i++) await readCard();
    expect(counts()).toEqual([5, 1]);

    // The opening closes when no read comes for OPENING_GAP_SECONDS (the marker expires).
    const line = accessed.mock.calls.map(([m]) => m).find((m) => m.athleteId === kid)!;
    await readOpenings.delete(
      openingKey({
        tenantId: line.tenantId,
        actorUserId: w.medic.userID,
        athleteId: kid,
        target: "medical_card",
        eventId: line.eventId,
        basis: "medical_staff",
        reasonCode: "emergency",
      }),
    );
    await readCard();
    expect(counts()).toEqual([6, 2]);

    // Another picked reason is another opening.
    await medical.medicalCard(
      { athleteId: kid, reasonCode: "pre_session_check" },
      { authData: w.medic },
    );
    expect(counts()).toEqual([7, 3]);
  });

  it("a card kept open 30 minutes starts a new family line (f4 cap)", async () => {
    const accessed = vi.spyOn(medicalAccessed, "publish");
    const readCard = () =>
      medical.medicalCard(
        { athleteId: kid, reasonCode: "injury_follow_up" },
        { authData: w.medic },
      );
    const lines = () =>
      accessed.mock.calls.filter(([m]) => m.actorUserId === w.medic.userID && m.athleteId === kid)
        .length;
    await readCard();
    await readCard();
    expect(lines()).toBe(1);
    // The opening started 30 minutes ago (the marker holds its start): the next read is new.
    const line = accessed.mock.calls.map(([m]) => m).find((m) => m.athleteId === kid)!;
    await readOpenings.set(
      openingKey({
        tenantId: line.tenantId,
        actorUserId: w.medic.userID,
        athleteId: kid,
        target: "medical_card",
        eventId: line.eventId,
        basis: "medical_staff",
        reasonCode: "injury_follow_up",
      }),
      String(Date.now() - 30 * 60 * 1000),
    );
    await readCard();
    expect(lines()).toBe(2);
    await readCard();
    expect(lines()).toBe(2);
  });

  it("a guardian's own reads are audited and never reach the family's log", async () => {
    const adam = w.u10.athletes[0]!;
    const accessed = vi.spyOn(medicalAccessed, "publish");
    for (let i = 0; i < 3; i++)
      await medical.medicalCard({ athleteId: adam }, { authData: w.guardian });
    expect(accessed.mock.calls.filter(([m]) => m.athleteId === adam)).toHaveLength(0);
  });
});
