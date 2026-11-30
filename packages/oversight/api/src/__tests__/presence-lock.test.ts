import { describe, expect, it } from "vitest";

import { isReauthRequired } from "../index";
import {
  AUTHORITIES,
  NEXT,
  PHONE,
  failure,
  key,
  make,
  type World,
} from "../testing/inspection-spine-test-kit";

/*
 * The presence lock fails closed (ACA-917): whatever goes wrong around it, a visit does not start away from the
 * place while the authority has the lock on. A value the contract does not know is refused and changes nothing; a
 * start with no stamp or with a stamp that does not exist is refused; a refused attempt to turn the lock off (no
 * fresh second factor) leaves it on, and the next start off site is still refused. Written against `OversightApi`
 * and run for both sample authorities.
 */

async function placeOf(t: World, inspectionId: string, offsetDegrees = 0) {
  const pack = await t.api.getVisitPack({ inspectionId });
  return {
    at: [pack.place.at[0] + offsetDegrees, pack.place.at[1]] as [number, number],
    accuracyM: 8,
  };
}

async function lockOn(t: World) {
  await t.official("head_of_licensing");
  const rules = await t.api.getVisitRules();
  const saved = await t.api.saveVisitRules({
    revision: rules.revision,
    presenceLock: "on",
    idempotencyKey: key(),
  });
  expect(saved.presenceLock).toBe("on");
  return saved;
}

describe.each(AUTHORITIES)("the presence lock fails closed (%s)", (authorityId) => {
  it("refuses a value it does not know and keeps the lock as it was", async () => {
    const t = make(authorityId);
    const saved = await lockOn(t);
    for (const value of ["disabled", "", "OFF", "true"]) {
      const refused = await failure(() =>
        t.api.saveVisitRules({
          revision: saved.revision,
          presenceLock: value as "on",
          idempotencyKey: key(),
        }),
      );
      expect(refused.code).toBe("invalid_argument");
    }
    expect((await t.api.getVisitRules()).presenceLock).toBe("on");
  });

  it("refuses a start with no stamp and with a stamp that does not exist", async () => {
    const t = make(authorityId);
    await lockOn(t);
    await t.official("inspector", 1);
    const none = await failure(() =>
      t.api.startVisit({ inspectionId: NEXT, idempotencyKey: key() }),
    );
    expect(none.reason).toBe("place_not_confirmed");
    const madeUp = await failure(() =>
      t.api.startVisit({ inspectionId: NEXT, stampId: "stp_made_up", idempotencyKey: key() }),
    );
    expect(["invalid_argument", "not_found", "failed_precondition"]).toContain(madeUp.code);
    // The place still decides: a stamp at the place starts the visit.
    const here = await t.stamp(NEXT, "start", { place: await placeOf(t, NEXT) }, PHONE[1]);
    const started = await t.api.startVisit({
      inspectionId: NEXT,
      stampId: here.stampId,
      idempotencyKey: key(),
    });
    expect(started.state).toBe("in_progress");
  });

  it("stays on after a refused attempt to turn it off, and still refuses a start off site", async () => {
    const t = make(authorityId);
    const saved = await lockOn(t);
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const refused = await failure(() =>
      t.api.saveVisitRules({
        revision: saved.revision,
        presenceLock: "off",
        idempotencyKey: key(),
      }),
    );
    expect(isReauthRequired(refused)).toBe(true);
    expect((await t.api.getVisitRules()).presenceLock).toBe("on");
    await t.official("inspector", 1);
    const far = await t.stamp(NEXT, "start", { place: await placeOf(t, NEXT, 0.01) }, PHONE[1]);
    expect(far).toMatchObject({ place: "off_site", startAllowed: false });
    const blocked = await failure(() =>
      t.api.startVisit({ inspectionId: NEXT, stampId: far.stampId, idempotencyKey: key() }),
    );
    expect(blocked.reason).toBe("place_not_confirmed");
  });
});
