import { describe, expect, it } from "vitest";

import { auditDraftProblem } from "../../audit/functions/audit";
import {
  CHALLENGE_REFUSAL,
  challengeDigest,
  challengeRefusal,
  coordinatesExpired,
  coordinatesPurgeBefore,
  deviceInReach,
  devicesInReach,
  HANDSHAKE_CODE_REFUSAL,
  HANDSHAKE_REFUSAL_REASONS,
  isPublicTokenShape,
  MAX_OFFLINE_CHALLENGES_PER_PURPOSE,
  mayDecideRebind,
  newChallengeBytes,
  newPublicHandshakeToken,
  offlineChallengePlan,
  provisionalRefusal,
  refusalAudit,
  publicTokenDigest,
  publicTokenMatches,
  resolveStampSilent,
  settleRefusal,
  silentStampAudit,
  VISIT_PACK_CACHEABLE,
  type ChallengePurpose,
  type OfficialReach,
  type StoredChallenge,
} from "../functions/presence-rules";

/* The seven backend decisions of the second check (ACA-883, IN-22; CTO decision of 26 Nov). */

const reach = (userID: string, over: Partial<OfficialReach> = {}): OfficialReach => ({
  userID,
  allReach: false,
  officeIDs: [],
  areaIDs: [],
  sports: null,
  ...over,
});

describe("bound devices: reach never widens", () => {
  const whole = reach("usr_chair", { allReach: true });
  const north = reach("usr_north", { officeIDs: ["office-north"] });
  const northInspector = reach("usr_insp_n", { officeIDs: ["office-north"] });
  const southInspector = reach("usr_insp_s", { officeIDs: ["office-south"] });
  const twoOffices = reach("usr_two", { officeIDs: ["office-north", "office-south"] });
  const unknown = reach("usr_unknown");

  it("an official always reaches their own devices", () => {
    expect(deviceInReach(southInspector, southInspector)).toBe(true);
    expect(deviceInReach(unknown, unknown)).toBe(true);
  });

  it("a whole-jurisdiction caller reaches everyone", () => {
    for (const o of [north, southInspector, twoOffices, unknown])
      expect(deviceInReach(whole, o)).toBe(true);
  });

  it("a regional reviewer reaches only officials wholly inside their offices", () => {
    expect(deviceInReach(north, northInspector)).toBe(true);
    expect(deviceInReach(north, southInspector)).toBe(false);
    expect(deviceInReach(north, twoOffices)).toBe(false);
    expect(deviceInReach(north, whole)).toBe(false);
    expect(deviceInReach(north, unknown)).toBe(false);
  });

  it("areas are compared by id, never through a wider area", () => {
    const dubai = reach("usr_dubai", { areaIDs: ["dubai"] });
    expect(deviceInReach(dubai, reach("usr_a", { areaIDs: ["dubai"] }))).toBe(true);
    expect(deviceInReach(dubai, reach("usr_b", { areaIDs: ["dubai", "sharjah"] }))).toBe(false);
    expect(deviceInReach(dubai, reach("usr_c", { areaIDs: ["dubai"], officeIDs: ["x"] }))).toBe(
      false,
    );
  });

  it("a sport-limited caller never reaches an official with more sports", () => {
    const football = reach("usr_f", { officeIDs: ["o"], sports: ["football"] });
    expect(
      deviceInReach(football, reach("usr_1", { officeIDs: ["o"], sports: ["football"] })),
    ).toBe(true);
    expect(deviceInReach(football, reach("usr_2", { officeIDs: ["o"], sports: null }))).toBe(false);
    expect(
      deviceInReach(football, reach("usr_3", { officeIDs: ["o"], sports: ["football", "tennis"] })),
    ).toBe(false);
  });

  it("the authority-wide list keeps only devices in reach", () => {
    const devices = [northInspector, southInspector, whole].map((owner, i) => ({
      id: `dev_${i}`,
      owner,
    }));
    expect(devicesInReach(north, devices).map((d) => d.id)).toEqual(["dev_0"]);
    expect(devicesInReach(whole, devices)).toHaveLength(3);
  });

  it("a rebind is decided by an approver in reach, never for their own device", () => {
    expect(mayDecideRebind(north, northInspector, true)).toBe(true);
    expect(mayDecideRebind(north, northInspector, false)).toBe(false);
    expect(mayDecideRebind(north, southInspector, true)).toBe(false);
    expect(mayDecideRebind(whole, whole, true)).toBe(false);
  });
});

describe("offline challenges: at most five single-use per purpose", () => {
  it("a pack carries five per offline purpose by default and never a handshake challenge", () => {
    expect(offlineChallengePlan()).toEqual({ start: 5, evidence: 5, close: 5, handshake: 0 });
  });

  it("clamps what is asked to one to five, and ignores other purposes", () => {
    expect(offlineChallengePlan({ start: 99, evidence: 0, close: 3, handshake: 4 })).toEqual({
      start: MAX_OFFLINE_CHALLENGES_PER_PURPOSE,
      evidence: 1,
      close: 3,
      handshake: 0,
    });
    expect(offlineChallengePlan({ start: Number.NaN, evidence: -2 })).toMatchObject({
      start: 5,
      evidence: 1,
    });
  });

  it("the pack is never cached", () => {
    expect(VISIT_PACK_CACHEABLE).toBe(false);
  });

  it("challenges are 256 random bits and stored only as a digest", () => {
    const a = newChallengeBytes();
    const b = newChallengeBytes();
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(a).not.toBe(b);
    expect(challengeDigest(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(challengeDigest(a)).not.toContain(a);
  });

  const now = new Date("2026-11-28T10:00:00Z");
  const stored: StoredChallenge = {
    purpose: "evidence",
    inspectionId: "ins_1",
    deviceId: "dev_1",
    expiresAt: "2026-11-28T20:00:00Z",
    usedAt: null,
  };
  const use: { purpose: ChallengePurpose; inspectionId: string; deviceId: string } = {
    purpose: "evidence",
    inspectionId: "ins_1",
    deviceId: "dev_1",
  };

  it("a fresh challenge for its purpose, visit and device signs once", () => {
    expect(challengeRefusal(stored, use, now)).toBeNull();
  });

  it("every unusable challenge answers the same code", () => {
    const cases: [StoredChallenge | null, typeof use][] = [
      [null, use],
      [{ ...stored, usedAt: "2026-11-28T09:00:00Z" }, use],
      [{ ...stored, expiresAt: "2026-11-28T10:00:00Z" }, use],
      [{ ...stored, expiresAt: "not a date" }, use],
      [stored, { ...use, purpose: "close" }],
      [stored, { ...use, inspectionId: "ins_2" }],
      [stored, { ...use, deviceId: "dev_2" }],
    ];
    for (const [s, u] of cases) expect(challengeRefusal(s, u, now)).toBe(CHALLENGE_REFUSAL);
  });
});

describe("retention: coordinates are kept 12 months", () => {
  it("purges what is older than 12 calendar months", () => {
    expect(coordinatesPurgeBefore(new Date("2026-11-28T10:00:00Z")).toISOString()).toBe(
      "2025-11-28T10:00:00.000Z",
    );
    expect(coordinatesPurgeBefore(new Date("2028-02-29T00:00:00Z")).toISOString()).toBe(
      "2027-02-28T00:00:00.000Z",
    );
  });

  it("keeps coordinates inside the year and drops older or unreadable ones", () => {
    const now = new Date("2026-11-28T10:00:00Z");
    expect(coordinatesExpired("2026-01-01T00:00:00Z", now)).toBe(false);
    expect(coordinatesExpired("2025-11-28T10:00:00Z", now)).toBe(false);
    expect(coordinatesExpired("2025-11-28T09:59:59Z", now)).toBe(true);
    expect(coordinatesExpired("garbage", now)).toBe(true);
  });
});

describe("refusals: uniform codes, provisional handshake refusals", () => {
  it("one answer for any unusable handshake code", () => {
    expect(HANDSHAKE_CODE_REFUSAL).toEqual({ code: "not_found", stable: "handshake_not_found" });
  });

  it("every refusal reason is recorded the same way, provisional, never obstruction", () => {
    for (const reason of HANDSHAKE_REFUSAL_REASONS)
      expect(provisionalRefusal(reason)).toEqual({ reason, recordedAs: "provisional" });
  });

  it("only the authority settles a refusal, once", () => {
    const p = provisionalRefusal("cannot_verify");
    expect(settleRefusal(p, "cleared")).toEqual({ reason: "cannot_verify", recordedAs: "cleared" });
    const o = settleRefusal(p, "obstruction")!;
    expect(o.recordedAs).toBe("obstruction");
    expect(settleRefusal(o, "cleared")).toBeNull();
  });
});

describe("refusal audit lines", () => {
  it("the provisional refusal is a system line, the settlement the official's decision", () => {
    const p = refusalAudit({ academyRef: "A-1" });
    expect(p.actor).toEqual({ kind: "system" });
    expect(p.what.key).toBe("oversight.audit.text.handshake_refused_provisional");
    expect(auditDraftProblem(p)).toBeNull();
    const s = refusalAudit({
      academyRef: "A-1",
      settledBy: {
        userId: "usr_01JD0000000000000000000000",
        role: "head_of_licensing",
        outcome: "cleared",
      },
    });
    expect(s.kind).toBe("decision");
    expect(s.what).toEqual({
      key: "oversight.audit.text.handshake_refusal_settled",
      params: { outcome: "cleared" },
    });
    expect(auditDraftProblem(s)).toBeNull();
  });
});

describe("stampVisit.silent: default false, derived, audited", () => {
  it("is false by default and a client hint never raises it", () => {
    expect(resolveStampSilent({})).toEqual({ silent: false, hintIgnored: false });
    expect(resolveStampSilent({ hint: true })).toEqual({ silent: false, hintIgnored: true });
    expect(resolveStampSilent({ hint: false, visitIsMystery: false })).toEqual({
      silent: false,
      hintIgnored: false,
    });
  });

  it("is true only for the server's mystery visit", () => {
    expect(resolveStampSilent({ visitIsMystery: true })).toEqual({
      silent: true,
      hintIgnored: false,
    });
    expect(resolveStampSilent({ hint: false, visitIsMystery: true })).toEqual({
      silent: true,
      hintIgnored: true,
    });
  });

  const actor = { userId: "usr_01JD0000000000000000000000", role: "inspector" };

  it("audits a silent stamp and an ignored hint with a valid line naming no academy", () => {
    const silent = silentStampAudit({ actor, stampId: "stp_1", silent: true, hintIgnored: false })!;
    expect(silent.what).toEqual({
      key: "oversight.audit.text.stamp_silent",
      params: { stamp: "stp_1" },
    });
    expect(silent.academy).toEqual({ kind: "hidden" });
    expect(auditDraftProblem(silent)).toBeNull();
    const hinted = silentStampAudit({ actor, stampId: "stp_2", silent: false, hintIgnored: true })!;
    expect(hinted.detail?.key).toBe("oversight.audit.text.stamp_silent_hint_ignored");
    expect(auditDraftProblem(hinted)).toBeNull();
  });

  it("writes nothing for an ordinary stamp", () => {
    expect(silentStampAudit({ actor, stampId: "stp_3", silent: false, hintIgnored: false })).toBe(
      null,
    );
  });
});

describe("public handshake tokens: 256 bits, HMAC-stored", () => {
  const key = "k".repeat(48);

  it("a token is 256 random bits in base64url", () => {
    const t = newPublicHandshakeToken();
    expect(isPublicTokenShape(t)).toBe(true);
    expect(Buffer.from(t, "base64url")).toHaveLength(32);
    expect(newPublicHandshakeToken()).not.toBe(t);
  });

  it("the stored digest is keyed, bound to the handshake and never the token", () => {
    const t = newPublicHandshakeToken();
    const d = publicTokenDigest(key, "hsk_1", t);
    expect(d).toMatch(/^[0-9a-f]{64}$/);
    expect(d).not.toContain(t);
    expect(publicTokenDigest("x".repeat(48), "hsk_1", t)).not.toBe(d);
    expect(publicTokenDigest(key, "hsk_2", t)).not.toBe(d);
    expect(() => publicTokenDigest("short", "hsk_1", t)).toThrow();
  });

  it("matches only the right token for the right handshake", () => {
    const t = newPublicHandshakeToken();
    const d = publicTokenDigest(key, "hsk_1", t);
    expect(publicTokenMatches(key, "hsk_1", t, d)).toBe(true);
    expect(publicTokenMatches(key, "hsk_2", t, d)).toBe(false);
    expect(publicTokenMatches(key, "hsk_1", newPublicHandshakeToken(), d)).toBe(false);
    expect(publicTokenMatches(key, "hsk_1", "not-a-token", d)).toBe(false);
    expect(publicTokenMatches(key, "hsk_1", t, "abcd")).toBe(false);
  });
});
