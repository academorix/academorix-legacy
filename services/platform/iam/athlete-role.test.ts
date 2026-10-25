import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, people } from "~encore/clients";

import type { AthleteUpdatedV1 } from "../../academy/people/events";
import { buildTestWorld, draft, type TestWorld } from "../../academy/people/testing";
import { authAs } from "../../lib/synthetic-auth";
import { onAthleteUpdated } from "./subscriptions";

/*
 * MOB-034: an athlete with their own login holds the `athlete` role (self) on the root, so they
 * read their own profile — and still not another athlete's.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("athrole");
});

let n = 0;
const teen = async () =>
  (
    await people.createAthlete(
      draft(W.teams.swim.id, {
        athlete: {
          firstName: "Zain",
          lastName: `Self${"ABCDEFGH"[n++]}`,
          dateOfBirth: `${new Date().getUTCFullYear() - 15}-01-01`,
          gender: "male",
        },
      }) as never,
      { authData: W.frontDesk },
    )
  ).athlete.id;

describe("iam ← people.athlete-updated", () => {
  it("grants the athlete role once; the athlete reads their own profile, not another's", async () => {
    const mine = await teen();
    const other = await teen();
    const userId = newPublicId("user");
    await people.linkAthleteLogin({ athleteId: mine, userId }, { authData: W.owner });
    const msg = {
      version: 1,
      dedupeKey: newPublicId("event"),
      tenantId: W.tenantId,
      athleteId: mine,
      selfUserId: userId,
      status: "active",
      linked: true,
      occurredAt: new Date().toISOString(),
    } as AthleteUpdatedV1;
    await onAthleteUpdated(msg);
    await onAthleteUpdated(msg); // redelivery
    const r = await iam.resolve({ userID: userId, tenantID: W.tenantId });
    expect(r.grants).toHaveLength(1);
    expect(r.grants[0]).toMatchObject({
      role: "athlete",
      scopePath: W.rootPath,
      conditions: ["self"],
    });

    const auth = { authData: authAs({ tenantID: W.tenantId, userID: userId, grants: r.grants }) };
    expect(await code(people.athleteProfile({ id: mine }, auth))).toBe("ok");
    expect(await code(people.athleteProfile({ id: other }, auth))).toBe("not_found");
  });

  it("ignores an athlete without a login", async () => {
    const userId = newPublicId("user");
    await onAthleteUpdated({
      version: 1,
      tenantId: W.tenantId,
      athleteId: newPublicId("athlete"),
      selfUserId: null,
      occurredAt: new Date().toISOString(),
    } as AthleteUpdatedV1);
    const r = await iam.resolve({ userID: userId, tenantID: W.tenantId });
    expect(r.grants).toHaveLength(0);
  });

  it("an ordinary edit or an archived athlete grants nothing (a revoke stays revoked)", async () => {
    const userId = newPublicId("user");
    const base = {
      version: 1,
      tenantId: W.tenantId,
      athleteId: newPublicId("athlete"),
      selfUserId: userId,
      occurredAt: new Date().toISOString(),
    };
    await onAthleteUpdated({ ...base, dedupeKey: "edit", status: "active" } as AthleteUpdatedV1);
    await onAthleteUpdated({
      ...base,
      dedupeKey: "archived",
      status: "archived",
      linked: true,
    } as AthleteUpdatedV1);
    const r = await iam.resolve({ userID: userId, tenantID: W.tenantId });
    expect(r.grants).toHaveLength(0);
  });
});
