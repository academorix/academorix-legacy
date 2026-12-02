import { errorCodeOf } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { wearables } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { setRelationsForTests } from "../modules/wearables/access/athlete-access.policy";
import { consentGiverReads } from "../modules/wearables/access/consent-giver.policy";
import { setFootbarFetchForTests } from "../modules/wearables/services/footbar-config.service";
import { handleFootbarCallback } from "../modules/wearables/actions/connect.action";
import type { EventSource } from "../modules/wearables/services/sessions.service";
import { fakeFootbar, wearablesWorld, type WearablesWorld } from "../contracts/testing/test-world";

/*
 * The from-18 rule for the Footbar data-sharing consent (ACA-2674, flag
 * `wearables.footbarConsentFromEighteen`, consent-giver.policy.ts): from 18 only the athlete records
 * it, under 18 only a guardian, staff never; an unreadable age refuses. With the flag off, main
 * hotfix #4's rule (R6): from 18 only the athlete, under 18 whoever holds `wearables.connect`. The
 * flag and the age are switched in this process (`consentGiverReads`); the caller's relationships
 * come from `setRelationsForTests`.
 */

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return ["ok", null];
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return [err.code ?? String(e), errorCodeOf(err.details) ?? null];
  }
};

const noEvents: EventSource = async () => [];
const fb = fakeFootbar();
const reads = { ...consentGiverReads };

let w: WearablesWorld;
let guardian: AuthData;
let self: AuthData;

/** Flag on or off, the athlete adult, under 18, or their age unreadable (null). */
function rule(on: boolean, adult: boolean | null) {
  consentGiverReads.flag = async () => on;
  consentGiverReads.adult = async () => {
    if (adult === null) throw new Error("people unreachable");
    return adult;
  };
}

const connect = (a: AuthData) =>
  wearables.connectFootbar(
    { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
    { authData: a },
  );

beforeAll(async () => {
  setFootbarFetchForTests(fb.fetch);
  w = await wearablesWorld("wcg");
  const root = w.teamPath.split(".")[0]!;
  guardian = authAs({ tenantID: w.tenantId, grants: [grant("guardian", root)], name: "Gina" });
  self = authAs({ tenantID: w.tenantId, grants: [grant("athlete", root)], name: "Sam" });
  setRelationsForTests((a) =>
    a.userID === guardian.userID
      ? { childIds: [w.athleteId], athleteId: null }
      : a.userID === self.userID
        ? { childIds: [], athleteId: w.athleteId }
        : {},
  );
});
afterEach(() => Object.assign(consentGiverReads, reads));
afterAll(() => {
  setRelationsForTests(null);
  setFootbarFetchForTests(null);
});

describe("flag off: main hotfix #4 (adult-consent.test.ts has every case)", () => {
  it("under 18: the owner and a guardian record it; the child themself can't", async () => {
    rule(false, false);
    expect(await refusal(connect(w.owner))).toEqual(["ok", null]);
    expect(await refusal(connect(guardian))).toEqual(["ok", null]);
    expect((await refusal(connect(self)))[0]).toBe("permission_denied");
  });

  it("18 or over: the guardian and staff are refused; the athlete records it themself", async () => {
    rule(false, true);
    const refused = ["permission_denied", "wearables_adult_athlete_decides"];
    expect(await refusal(connect(guardian))).toEqual(refused);
    expect(await refusal(connect(w.owner))).toEqual(refused);
    expect(await refusal(connect(self))).toEqual(["ok", null]);
  });
});

describe("flag on, athlete under 18: only a guardian", () => {
  it("a guardian records it", async () => {
    rule(true, false);
    expect(await refusal(connect(guardian))).toEqual(["ok", null]);
  });

  it("staff, a coach and the child themself are refused", async () => {
    rule(true, false);
    const refused = ["permission_denied", "wearables_guardian_decides"];
    expect(await refusal(connect(w.owner))).toEqual(refused);
    expect(await refusal(connect(w.coach))).toEqual(refused);
    expect(await refusal(connect(self))).toEqual(refused);
  });

  it("the view says who decides", async () => {
    rule(true, false);
    const v = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: w.owner });
    expect(v.canConnect).toBe(false);
    expect(v.blockedReason).toMatch(/parent or guardian/);
    const g = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: guardian });
    expect(g.canConnect).toBe(true);
  });
});

describe("flag on, athlete 18 or over: only the athlete", () => {
  it("a guardian, the owner and a coach are refused", async () => {
    rule(true, true);
    const refused = ["permission_denied", "wearables_adult_athlete_decides"];
    expect(await refusal(connect(guardian))).toEqual(refused);
    expect(await refusal(connect(w.owner))).toEqual(refused);
    expect(await refusal(connect(w.coach))).toEqual(refused);
  });

  it("the athlete records it for themself and the link completes", async () => {
    rule(true, true);
    const v = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: self });
    expect(v.canConnect).toBe(true);
    const r = await connect(self);
    expect((await handleFootbarCallback({ code: "cg1", state: r.state }, noEvents)).outcome).toBe(
      "connected",
    );
    const after = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: self });
    expect(after.consent.granted).toBe(true);
  });

  it("a guardian can't withdraw it for the adult; the athlete can", async () => {
    rule(true, true);
    expect(
      await refusal(
        wearables.disconnectFootbar(
          { idempotencyKey: idem(), athleteId: w.athleteId, keepImported: true },
          { authData: guardian },
        ),
      ),
    ).toEqual(["permission_denied", "wearables_adult_athlete_decides"]);
    const s = await wearables.disconnectFootbar(
      { idempotencyKey: idem(), athleteId: w.athleteId, keepImported: true },
      { authData: self },
    );
    expect(s.status).toBe("revoked");
  });
});

describe("flag on, edges", () => {
  it("an unreadable age refuses (never falls back to the permission)", async () => {
    rule(true, null);
    expect(await refusal(connect(guardian))).toEqual([
      "failed_precondition",
      "wearables_consent_giver_unknown",
    ]);
    const v = await wearables.footbarStatus({ athleteId: w.athleteId }, { authData: guardian });
    expect(v.canConnect).toBe(false);
  });

  it("a caller who doesn't reach the athlete still gets not_found", async () => {
    rule(true, true);
    expect((await refusal(connect(w.stranger)))[0]).toBe("not_found");
  });
});
