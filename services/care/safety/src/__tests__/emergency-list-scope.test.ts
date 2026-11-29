import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { safety, scheduling } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../lib/testing";
import { soonSession } from "../../../../academy/scheduling/src/__tests__/test-world";
import { BroadcastRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { careWorld, type CareWorld } from "./test-world";

/*
 * The console's alert list shows an alert only when it touches at least one session inside the
 * caller's own scope. An alert with no session in reach is simply absent (no count, no hint).
 * Academy-wide holders see every alert. Acting on one still needs every session in scope.
 */

let w: CareWorld;
let u10Only: AuthData;
let u12Only: AuthData;
const ids = { u10: "", u12: "", both: "" };
let u10Session: string;
let u12Session: string;

beforeAll(async () => {
  w = await careWorld("emergencylist");
  // A U12 family, so an alert for U12's session reaches someone.
  await safety.syncAthlete(
    {
      athleteId: w.u12.athletes[0]!,
      scopePath: w.u12.path,
      firstName: "Girl0",
      lastName: "Family0",
      dateOfBirth: `${new Date().getUTCFullYear() - 11}-01-15`,
      guardians: [{ userId: newPublicId("user"), name: "Huda Parent", isPrimary: true }],
      teams: [{ teamId: w.u12.id, teamName: "U12 Girls", teamPath: w.u12.path }],
    },
    { authData: w.owner },
  );
  u10Only = authAs({
    tenantID: w.tenantId,
    grants: [grant("admin", w.u10.path)],
    name: "Sami Scoped",
  });
  u12Only = authAs({
    tenantID: w.tenantId,
    grants: [grant("admin", w.u12.path)],
    name: "Rana Scoped",
  });
  u10Session = await soonSession(w, 90);
  u12Session = await soonSession(w, 150, { teamId: w.u12.id });
  const send = async (eventIds: string[]) =>
    (
      await safety.sendEmergencyBroadcast(
        {
          idempotencyKey: idem(),
          kind: "facility",
          title: "Pitch closed",
          message:
            "The pitch is closed for repairs. Everyone waits in the clubhouse until staff say so.",
          eventIds,
          cancelSessions: false,
        },
        { authData: w.owner },
      )
    ).id;
  ids.u10 = await send([u10Session]);
  ids.u12 = await send([u12Session]);
  ids.both = await send([u10Session, u12Session]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string; message?: string; details?: unknown }) => ({
      code: e.code,
      message: e.message,
      details: e.details,
    }),
  );

/** Alerts written straight into safety's table (a long history without hundreds of sends). */
async function storeAlerts(eventId: string, count: number, sentFrom: number) {
  const out: string[] = [];
  await withTenant(await getOrm(), w.owner, async (em) => {
    for (let i = 0; i < count; i++) {
      const b = em.create(BroadcastRow, {
        id: newPublicId("emergencyBroadcast") as never,
        tenantId: w.tenantId as never,
        kind: "facility",
        title: `Stored alert ${i}`,
        message:
          "The pitch is closed for repairs. Everyone waits in the clubhouse until staff say so.",
        eventIds: [eventId],
        sessions: [],
        sentBy: w.owner.userID as never,
        sentByName: "Olivia Owner",
        sentAt: new Date(sentFrom + i * 1000),
        closedAt: null,
        notifiedAt: new Date(sentFrom + i * 1000),
        handedOff: 0,
        handoffCompletedAt: null,
        handoffStartedAt: null,
        handoffRunning: 0,
        sentRecordedAt: null,
        requestKey: null,
        cancelSessions: false,
        cancelClaimedAt: null,
        cancelResult: null,
        discardedAt: null,
      });
      out.push(b.id as string);
    }
    await em.flush();
  });
  return out;
}

const listed = async (as: AuthData) =>
  (await safety.emergencyBroadcasts({ authData: as })).broadcasts.map((b) => b.id);

describe("the alert list shows alerts that touch the caller's own scope", () => {
  it("a team-scoped user sees their team's alert and the academy-wide one, not another team's", async () => {
    const u10 = await listed(u10Only);
    expect(u10).toContain(ids.u10);
    expect(u10).toContain(ids.both);
    expect(u10).not.toContain(ids.u12);

    const u12 = await listed(u12Only);
    expect(u12).toContain(ids.u12);
    expect(u12).toContain(ids.both);
    expect(u12).not.toContain(ids.u10);
  });

  it("the owner sees every alert, newest first", async () => {
    const all = await listed(w.owner);
    expect(all.slice(0, 3)).toEqual([ids.both, ids.u12, ids.u10]);
  });

  it("one alert opens for a caller only when it is in reach; otherwise it answers like an unknown id", async () => {
    const open = (id: string, as: AuthData) => safety.emergencyBroadcast({ id }, { authData: as });
    const unknown = await refusal(open(newPublicId("emergencyBroadcast"), u10Only));
    expect(unknown).toMatchObject({ code: "not_found", message: "alert not found" });
    expect(await refusal(open(ids.u12, u10Only))).toEqual(unknown);
    expect(await refusal(open(ids.u10, u12Only))).toEqual(unknown);
    expect((await open(ids.u10, u10Only)).id).toBe(ids.u10);
    expect((await open(ids.both, u10Only)).id).toBe(ids.both);
    expect((await open(ids.u12, w.owner)).id).toBe(ids.u12);
  });

  // Last: it adds a long history of newer alerts.
  it("pages a long history by (sent time, id): an alert sent mid-read is never listed twice", async () => {
    const base = Date.now() + 60_000;
    // Newest first: 199 alerts out of the U10 user's reach, then one in reach at row 200.
    const [edge] = await storeAlerts(u10Session, 1, base);
    await storeAlerts(u12Session, 199, base + 10_000);
    // An alert sent while the list is being read (after its first page).
    const through = scheduling.sessionsInfo;
    let midRead = "";
    vi.spyOn(scheduling, "sessionsInfo").mockImplementation(async (req, o) => {
      if (!midRead) midRead = (await storeAlerts(u10Session, 1, base + 400_000))[0]!;
      return through(req, o);
    });
    const u10 = await listed(u10Only);
    expect(midRead).not.toBe("");
    expect(new Set(u10).size).toBe(u10.length);
    expect(u10).toContain(edge);
    // The page boundary is crossed: the older alerts in reach are still listed.
    expect(u10).toContain(ids.both);
    expect(u10).toContain(ids.u10);
    expect(u10).not.toContain(ids.u12);
  });
});
