import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../../../lib/testing";
import { EventRow } from "../../../../../../academy/scheduling/src/database/entities/entities";
import { getOrm as schedulingOrm } from "../../../../../../academy/scheduling/src/database/orm";
import { soonSession } from "../../../../../../academy/scheduling/src/__tests__/test-world";
import { sweepTenant } from "../actions/emergency-sweeper";
import { emergencyHandoff } from "../../../infra/topics";
import { careWorld, settled, type CareWorld } from "../../../__tests__/test-world";

/*
 * Send again, Close and Discard stay inside the sender's safety scope, like the send itself: a
 * sender may act on an alert only when they hold `safety.manage` on every one of its sessions.
 * Anything else answers exactly like an alert that doesn't exist (no existence leak) and changes
 * nothing. A holder of `safety.manage` on the whole academy acts on every alert.
 */

let w: CareWorld;
let scoped: AuthData;
let u10Session: string;
let u12Session: string;
beforeAll(async () => {
  w = await careWorld("emergencymanage");
  scoped = authAs({
    tenantID: w.tenantId,
    grants: [grant("admin", w.u10.path)],
    name: "Sami Scoped",
  });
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
  u10Session = await soonSession(w, 90);
  u12Session = await soonSession(w, 150, { teamId: w.u12.id });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const alert = (eventIds: string[], title = "Pitch closed") => ({
  idempotencyKey: idem(),
  kind: "facility",
  title,
  message: "The pitch is closed for repairs. Everyone waits in the clubhouse until staff say so.",
  eventIds,
  cancelSessions: false,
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

const resend = (id: string, as: AuthData) =>
  safety.resendEmergencyBroadcast({ idempotencyKey: idem(), id }, { authData: as });
const close = (id: string, as: AuthData) =>
  safety.closeEmergencyBroadcast({ idempotencyKey: idem(), id }, { authData: as });
const discard = (id: string, as: AuthData) =>
  safety.discardEmergencyBroadcast({ idempotencyKey: idem(), id }, { authData: as });

const stored = async (id: string) =>
  (await safety.emergencyBroadcasts({ authData: w.owner })).broadcasts.find((b) => b.id === id)!;

/** An alert sent as `as`, handed off to everyone (the job runs after the request answers). */
async function live(eventIds: string[], as: AuthData = w.owner) {
  const b = await safety.sendEmergencyBroadcast(alert(eventIds), { authData: as });
  await settled(w, b.id);
  return b.id;
}

/** An alert whose job was lost and that the sweeper gave up on: stored as "Not sent". */
async function unsent(eventIds: string[], title: string) {
  const lost = vi.spyOn(emergencyHandoff, "publish").mockResolvedValue("" as never);
  let id: string;
  try {
    id = (await safety.sendEmergencyBroadcast(alert(eventIds, title), { authData: w.owner })).id;
    await sweepTenant(w.tenantId, { graceMs: 0, maxIdleSweeps: 0, onlyIds: [id] });
  } finally {
    lost.mockRestore();
  }
  expect((await stored(id)).notifiedAt).toBeNull();
  return id;
}

describe("managing an emergency alert stays inside the sender's safety scope", () => {
  it("a team-scoped sender can't send again, close or discard another team's alert", async () => {
    const unknownId = newPublicId("emergencyBroadcast");
    const unknown = {
      resend: await refusal(resend(unknownId, scoped)),
      close: await refusal(close(unknownId, scoped)),
      discard: await refusal(discard(unknownId, scoped)),
    };
    expect(unknown.resend).toMatchObject({ code: "not_found", message: "alert not found" });

    const other = await live([u12Session]);
    const mixed = await live([u10Session, u12Session]);
    for (const id of [other, mixed]) {
      expect(await refusal(resend(id, scoped))).toEqual(unknown.resend);
      expect(await refusal(close(id, scoped))).toEqual(unknown.close);
      expect((await stored(id)).closedAt).toBeNull();
    }

    const notSent = await unsent([u12Session], "Gate closed for the other team");
    expect(await refusal(discard(notSent, scoped))).toEqual(unknown.discard);
    expect(await refusal(resend(notSent, scoped))).toEqual(unknown.resend);
    const left = await stored(notSent);
    expect(left.closedAt).toBeNull();
    expect(left.notifiedAt).toBeNull();
  });

  it("the same sender manages an alert for their own team's sessions", async () => {
    const own = await live([u10Session], scoped);
    expect((await resend(own, scoped)).id).toBe(own);
    expect((await close(own, scoped)).closedAt).not.toBeNull();
    const notSent = await unsent([u10Session], "Gate closed for our team");
    expect((await discard(notSent, scoped)).closedAt).not.toBeNull();
  });

  it("an owner with an academy-wide grant manages alerts for every team", async () => {
    const both = await live([u10Session, u12Session]);
    expect((await resend(both, w.owner)).id).toBe(both);
    expect((await close(both, w.owner)).closedAt).not.toBeNull();
    const notSent = await unsent([u12Session], "Gate closed, owner discards");
    expect((await discard(notSent, w.owner)).closedAt).not.toBeNull();
  });

  it("a session deleted from the schedule doesn't stop a scoped sender closing or discarding their own alert", async () => {
    // Hard-deleted from scheduling (sessions are normally cancelled; this is the rare case).
    const gone = async (eventId: string) =>
      withTenant(await schedulingOrm(), w.owner, (em) =>
        em.nativeDelete(EventRow, { id: eventId as never }),
      );
    const kept = await soonSession(w, 200);
    const deleted = await soonSession(w, 260);
    const own = await live([kept, deleted], scoped);
    const notSentKeeps = await soonSession(w, 320);
    const notSentGoes = await soonSession(w, 380);
    const notSent = await unsent([notSentKeeps, notSentGoes], "Gate closed, one session gone");
    await gone(deleted);
    await gone(notSentGoes);
    expect((await close(own, scoped)).closedAt).not.toBeNull();
    expect((await discard(notSent, scoped)).closedAt).not.toBeNull();

    // The sessions that remain must all be in scope: another team's keeps it out of reach.
    const theirs = await soonSession(w, 440, { teamId: w.u12.id });
    const alsoDeleted = await soonSession(w, 500);
    const mixed = await live([theirs, alsoDeleted]);
    await gone(alsoDeleted);
    const unknown = await refusal(close(newPublicId("emergencyBroadcast"), scoped));
    expect(await refusal(close(mixed, scoped))).toEqual(unknown);
    expect((await stored(mixed)).closedAt).toBeNull();
  });
});
