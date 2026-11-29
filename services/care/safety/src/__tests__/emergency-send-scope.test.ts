import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { soonSession } from "../../../../academy/scheduling/src/__tests__/test-world";
import { authAs, grant, idem } from "../../../../lib/testing";
import type { AuthData } from "../../../../lib/auth-data";
import { careWorld, type CareWorld } from "./test-world";

/*
 * Who may alert which sessions (review L5): a sender alerts only sessions inside their own
 * safety scope, the same set the candidate list shows them. Another branch's session answers
 * exactly like a session that doesn't exist (no existence leak) and nothing is stored or sent.
 * An academy-wide alert stays possible for a holder of `safety.manage` on the whole academy.
 */

let w: CareWorld;
let u10Session: string;
let u12Session: string;
beforeAll(async () => {
  w = await careWorld("emergencyscope");
  u10Session = await soonSession(w, 90);
  u12Session = await soonSession(w, 150, { teamId: w.u12.id });
});

const alert = (eventIds: string[]) => ({
  idempotencyKey: idem(),
  kind: "facility",
  title: "Pitch closed",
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

const broadcastIds = async () =>
  (await safety.emergencyBroadcasts({ authData: w.owner })).broadcasts.map((b) => b.id).sort();

describe("emergency alerts stay inside the sender's safety scope", () => {
  it("a team-scoped sender can't alert another team's session: not found, like an unknown id", async () => {
    const sender: AuthData = authAs({
      tenantID: w.tenantId,
      grants: [grant("admin", w.u10.path)],
      name: "Sami Scoped",
    });
    const offered = (await safety.emergencyCandidates({ authData: sender })).candidates.map(
      (c) => c.session.id,
    );
    expect(offered).toContain(u10Session);
    expect(offered).not.toContain(u12Session);

    const before = await broadcastIds();
    const unknown = await refusal(
      safety.sendEmergencyBroadcast(alert([newPublicId("event")]), { authData: sender }),
    );
    expect(unknown).toMatchObject({ code: "not_found", message: "session not found" });
    const outside = await refusal(
      safety.sendEmergencyBroadcast(alert([u12Session]), { authData: sender }),
    );
    expect(outside).toEqual(unknown);
    // One session of their own doesn't carry another team's along.
    const mixed = await refusal(
      safety.sendEmergencyBroadcast(alert([u10Session, u12Session]), { authData: sender }),
    );
    expect(mixed).toEqual(unknown);
    expect(await broadcastIds()).toEqual(before);

    const sent = await safety.sendEmergencyBroadcast(alert([u10Session]), { authData: sender });
    expect(sent.eventIds).toEqual([u10Session]);
  });

  it("an owner with an academy-wide grant alerts sessions in every team", async () => {
    const sent = await safety.sendEmergencyBroadcast(alert([u10Session, u12Session]), {
      authData: w.owner,
    });
    expect(sent.eventIds).toEqual([u10Session, u12Session]);
  });
});
