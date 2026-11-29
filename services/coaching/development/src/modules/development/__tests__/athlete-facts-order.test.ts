import { withTenant, newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { idem } from "../../../../../../lib/testing";
import { DevAthleteRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onAthleteUpdated } from "../listeners/subscriptions";
import { devWorld, type DevWorld } from "../../../__tests__/test-world";

/*
 * X15: people.athlete-updated messages can arrive out of order. An older "no own login"
 * message delivered after a newer "linked" one must not wipe the athlete's selfUserId (it made
 * a demo athlete's Home answer not_found); the newer facts stand, and a later one still applies.
 * A message with no login never clears a stored one (people never unlinks a login).
 */
let W: DevWorld;
beforeAll(async () => {
  W = await devWorld("facts");
});

const message = (athleteId: string, selfUserId: string | null, at: Date) => ({
  version: 1 as const,
  dedupeKey: idem(),
  tenantId: W.tenantId,
  athleteId,
  scopePath: W.rootPath,
  firstName: "Kid",
  lastName: "Family",
  dateOfBirth: "2012-03-01",
  gender: "male",
  photoConsent: true,
  selfUserId,
  status: "active",
  occurredAt: at.toISOString(),
});

const selfOf = async (athleteId: string) =>
  (
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(DevAthleteRow, { id: athleteId as never }),
    )
  ).selfUserId;

describe("athlete facts ordering (X15)", () => {
  it("an older message cannot overwrite a newer one; a later one still applies", async () => {
    const kid = W.u10.athletes[0]!;
    const login = newPublicId("user");
    const t0 = Date.now();
    await onAthleteUpdated(message(kid, login, new Date(t0)));
    expect(await selfOf(kid)).toBe(login);

    // The older "no login yet" message arrives last: ignored.
    await onAthleteUpdated(message(kid, null, new Date(t0 - 60_000)));
    expect(await selfOf(kid)).toBe(login);

    // A later message without a login keeps it: people never unlinks one (linkAthleteLogin sets it
    // once and refuses a second), so a missing login is only ever an older snapshot.
    await onAthleteUpdated(message(kid, null, new Date(t0 + 60_000)));
    expect(await selfOf(kid)).toBe(login);

    // A genuinely later change that carries a login still applies.
    const later = newPublicId("user");
    await onAthleteUpdated(message(kid, later, new Date(t0 + 120_000)));
    expect(await selfOf(kid)).toBe(later);
  });
});
