import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { MarkRow } from "../../../database/entities/entities";
import {
  lateMinutesOf,
  latePickupsFor,
  waitingAfterScheduledEnd,
  waitingBySession,
  waitingChildren,
} from "../actions/late-pickup.action";
import { getOrm } from "../../../database/orm";

/* Spec 057 V.45: children still waiting after their session ended — a count per session. */

const MIN = 60_000;
const now = new Date("2026-10-24T17:30:00Z");
const ago = (m: number) => new Date(now.getTime() - m * MIN);

describe("waitingBySession", () => {
  const mark = (
    eventId: string,
    athleteId: string,
    stage: string,
    m: number,
    byUser = "usr_c",
  ) => ({
    eventId,
    athleteId,
    stage,
    at: ago(m),
    byUser,
  });

  it("counts children ended in the window and not picked up, per session", () => {
    const r = waitingBySession(
      [
        mark("evt_a", "ath_1", "ended", 20),
        mark("evt_a", "ath_2", "ended", 20),
        mark("evt_a", "ath_2", "picked_up", 18),
        mark("evt_a", "ath_3", "ended", 19, "usr_d"),
        // Everyone collected.
        mark("evt_b", "ath_4", "ended", 30),
        mark("evt_b", "ath_4", "picked_up", 25),
        // Ended too recently.
        mark("evt_c", "ath_5", "ended", 5),
      ],
      ago(120),
      ago(15),
    );
    expect(r).toEqual([
      { eventId: "evt_a", waiting: 2, endedAt: ago(20), endedBy: ["usr_c", "usr_d"] },
    ]);
  });

  it("a bad setting keeps 15 minutes; 0 is off", () => {
    expect(lateMinutesOf(0)).toBe(0);
    expect(lateMinutesOf(30)).toBe(30);
    expect(lateMinutesOf(500)).toBe(15);
    expect(lateMinutesOf("x")).toBe(15);
  });
});

describe("waitingAfterScheduledEnd", () => {
  const mark = (eventId: string, athleteId: string, stage: string, byUser = "usr_c") => ({
    eventId,
    athleteId,
    stage,
    at: ago(90),
    byUser,
  });

  it("counts arrivals not picked up once a never-ended session is past its scheduled end", () => {
    const r = waitingAfterScheduledEnd(
      [
        mark("evt_a", "ath_1", "arrived", "usr_desk"),
        mark("evt_a", "ath_1", "running"),
        mark("evt_a", "ath_2", "checked_in", "usr_desk"),
        mark("evt_a", "ath_3", "arrived", "usr_desk"),
        mark("evt_a", "ath_3", "picked_up", "usr_desk"),
        // Ended in the app: the end-mark path owns it.
        mark("evt_b", "ath_4", "arrived"),
        mark("evt_b", "ath_4", "ended"),
        // Scheduled end too recent.
        mark("evt_c", "ath_5", "arrived"),
      ],
      new Map([
        ["evt_a", ago(20)],
        ["evt_b", ago(20)],
        ["evt_c", ago(5)],
      ]),
      ago(120),
      ago(15),
    );
    expect(r).toEqual([{ eventId: "evt_a", waiting: 2, endedAt: ago(20), endedBy: ["usr_c"] }]);
  });
});

describe("waitingChildren (ACA-3101: whose nodes pick the leads to tell)", () => {
  it("per session, every child with a mark and no picked_up mark", () => {
    const m = (eventId: string, athleteId: string, stage: string) => ({
      eventId,
      athleteId,
      stage,
    });
    const r = waitingChildren([
      m("evt_a", "ath_2", "ended"),
      m("evt_a", "ath_1", "ended"),
      m("evt_a", "ath_3", "ended"),
      m("evt_a", "ath_3", "picked_up"),
      m("evt_b", "ath_4", "arrived"),
      m("evt_b", "ath_4", "checked_in"),
      m("evt_c", "ath_5", "picked_up"),
    ]);
    expect([...r]).toEqual([
      ["evt_a", ["ath_1", "ath_2"]],
      ["evt_b", ["ath_4"]],
    ]);
  });
});

describe("latePickupsFor", () => {
  it("finds the academy's late session and nobody else's", async () => {
    const A = newPublicId("tenant");
    const B = newPublicId("tenant");
    const eventId = newPublicId("event");
    const coach = newPublicId("user");
    await withTenant(await getOrm(), { tenantID: A }, async (em) => {
      for (const [athleteId, stage, m] of [
        [newPublicId("athlete"), "ended", 20],
        [newPublicId("athlete"), "ended", 20],
      ] as const)
        em.create(MarkRow, {
          eventId: eventId as never,
          athleteId: athleteId as never,
          stage,
          tenantId: A as never,
          at: ago(m),
          byUser: coach as never,
          note: null,
        });
      await em.flush();
    });
    expect(await latePickupsFor(A, now)).toBe(1);
    expect(await latePickupsFor(B, now)).toBe(0);
  });
});
