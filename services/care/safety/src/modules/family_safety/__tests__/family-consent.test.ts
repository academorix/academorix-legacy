import { newPublicId, withTenant } from "@academorix/db";
import {
  FAMILY_CONSENT_KIND,
  FAMILY_CONSENT_VERSION,
  LEGAL_VERSION,
  errorCodeOf,
} from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { intentsPort } from "../../read_model/services/core.service";
import { ConsentRow } from "../../../database/entities/entities";
import { DEMO_FAMILY_CONSENT_CHANNEL } from "../actions/family-consent.action";
import { consentChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { careWorld, type CareWorld } from "../../../__tests__/test-world";

/*
 * First-use family consent (owner decision of 27 Nov 2026, FIG-88): the gate (a guardian is
 * blocked and the child's video analysis, AI and wearables answers are no until the family
 * consents), the re-ask on a version bump, the console's read-only report, tenant isolation, and
 * that nothing a notification, an event or an audit line carries names a child or holds the text.
 */

let A: CareWorld;
let B: CareWorld;
beforeAll(async () => {
  A = await careWorld("sfca");
  B = await careWorld("sfcb");
});
afterEach(() => vi.restoreAllMocks());

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return ["ok", null];
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return [err.code ?? String(e), errorCodeOf(err.details) ?? null];
  }
};

const as = (authData: AuthData) => ({ authData });
const give = (g: AuthData, channel = "mobile", version = FAMILY_CONSENT_VERSION) =>
  safety.giveFamilyConsent({ idempotencyKey: idem(), version, channel }, as(g));

let n = 0;
/** A family of its own in world `w`: a guardian and their children (age 9 unless given). */
async function family(w: CareWorld, ages: number[] = [9], coGuardian?: AuthData) {
  n++;
  const g = authAs({
    tenantID: w.tenantId,
    grants: [grant("guardian", w.rootPath)],
    name: `Gina Family${n}`,
  });
  const kids: { id: string; firstName: string; lastName: string }[] = [];
  for (const [i, age] of ages.entries()) {
    const kid = { id: newPublicId("athlete"), firstName: `Zayna${n}x${i}`, lastName: `Qadri${n}` };
    await safety.syncAthlete(
      {
        athleteId: kid.id,
        scopePath: w.u10.path,
        firstName: kid.firstName,
        lastName: kid.lastName,
        dateOfBirth: `${new Date().getUTCFullYear() - age}-03-01`,
        athleteUserId: null,
        guardians: [
          { userId: g.userID, name: `Gina Family${n}`, isPrimary: true },
          ...(coGuardian
            ? [{ userId: coGuardian.userID, name: "Co Guardian", isPrimary: false }]
            : []),
        ],
        teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
      },
      as(w.owner),
    );
    kids.push(kid);
  }
  return { g, kids, ids: kids.map((k) => k.id) };
}

/** Every Consent Centre yes the three gated features need, given by the guardian. */
async function allowEverything(g: AuthData, athleteId: string) {
  for (const kind of ["video", "ai", "video_analysis", "skills_challenges"])
    await safety.setConsent({ idempotencyKey: idem(), athleteId, kind, granted: true }, as(g));
}

const gates = async (w: CareWorld, ids: string[]) => {
  const c = as(w.coach);
  const ai = await safety.aiConsents({ athleteIds: ids }, c);
  return {
    ai: ai.allowed,
    aiFamilyRequired: ai.familyConsentRequired,
    video: (await safety.videoConsents({ athleteIds: ids }, c)).allowed,
    skills: (await safety.skillsConsents({ athleteIds: ids }, c)).allowed,
    family: (await safety.familyConsents({ athleteIds: ids }, c)).allowed,
  };
};

const ledger = async (w: CareWorld, athleteId: string) =>
  withTenant(await getOrm(), w.owner, (em) =>
    em.find(
      ConsentRow,
      { athleteId: athleteId as never, kind: FAMILY_CONSENT_KIND },
      { orderBy: { at: "asc" } },
    ),
  );

describe("the gate: blocked before the consent, allowed after", () => {
  it("a guardian is blocked and the child's gated features are off until the family consents", async () => {
    const { g, ids } = await family(A);
    const [child] = ids as [string];
    const before = await safety.familyConsentStatus(as(g));
    expect(before).toMatchObject({
      version: FAMILY_CONSENT_VERSION,
      state: "required",
      blocking: true,
      canRecord: true,
      given: null,
      children: [{ athleteId: child, unlocked: false, pending: true }],
    });
    expect(before.documents.map((d) => [d.kind, d.version])).toEqual([
      ["privacy_notice", LEGAL_VERSION],
      ["dpa", LEGAL_VERSION],
      ["sub_processors", LEGAL_VERSION],
    ]);
    // CTO rulings of 28 and 29 Nov 2026: stored in Qatar; AI in Sweden + US; video in NL.
    expect(before.locations).toEqual({
      storage: { provider: "google_cloud", region: "me-central1", place: "qa" },
      ai: ["se", "us"],
      video: ["nl"],
    });
    expect([...before.features].sort()).toEqual(["ai", "video_analysis", "wearables"]);

    // Every Consent Centre yes is there, but without the family consent nothing runs.
    await allowEverything(g, child);
    expect(await gates(A, [child])).toEqual({
      ai: [],
      aiFamilyRequired: [child],
      video: [],
      skills: [],
      family: [],
    });

    const after = await give(g);
    expect(after).toMatchObject({
      state: "given",
      blocking: false,
      given: { version: FAMILY_CONSENT_VERSION, channel: "mobile" },
      children: [{ athleteId: child, unlocked: true, pending: false }],
    });
    expect(await gates(A, [child])).toEqual({
      ai: [child],
      aiFamilyRequired: [],
      video: [child],
      skills: [child],
      family: [child],
    });

    // The ledger: who, when, version and channel; never the text.
    const rows = await ledger(A, child);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      granted: true,
      byUser: g.userID,
      textVersion: FAMILY_CONSENT_VERSION,
      channel: "mobile",
      note: null,
    });
    // It is not a Consent Centre toggle: the centre's current set and history leave it out.
    const centre = await safety.consentCenter({ athleteId: child }, as(g));
    expect(Object.keys(centre.current)).not.toContain(FAMILY_CONSENT_KIND);
    expect(centre.history.map((h) => h.kind)).not.toContain(FAMILY_CONSENT_KIND);

    // The same yes again (a retry, a second device) records nothing new.
    await give(g, "console");
    expect(await ledger(A, child)).toHaveLength(1);
  });

  it("the console channel is recorded; an unknown channel or another version records nothing", async () => {
    const { g, ids } = await family(A);
    const [child] = ids as [string];
    expect(await refusal(give(g, "web"))).toEqual([
      "invalid_argument",
      "safety_family_consent_unknown_channel",
    ]);
    expect(await refusal(give(g, "mobile", `${LEGAL_VERSION}+1999-01-01.1`))).toEqual([
      "failed_precondition",
      "safety_family_consent_version_changed",
    ]);
    expect(await ledger(A, child)).toHaveLength(0);
    await give(g, "console");
    expect((await ledger(A, child)).map((r) => r.channel)).toEqual(["console"]);
  });

  it("one consent covers all the guardian's children under 18; an adult athlete is never gated", async () => {
    const { g, ids } = await family(A, [8, 12, 20]);
    const [younger, older, adult] = ids as [string, string, string];
    const s = await safety.familyConsentStatus(as(g));
    expect(s.children.map((c) => c.athleteId).sort()).toEqual([younger, older].sort());
    expect((await gates(A, [adult])).family).toEqual([adult]);
    await give(g);
    expect((await gates(A, [younger, older])).family.sort()).toEqual([younger, older].sort());
    expect(await ledger(A, adult)).toHaveLength(0);
  });

  it("each guardian is asked in their own app; the first yes unlocks the child", async () => {
    const co = authAs({
      tenantID: A.tenantId,
      grants: [grant("guardian", A.rootPath)],
      name: "Co Guardian",
    });
    const { g, ids } = await family(A, [9], co);
    const [child] = ids as [string];
    await give(g);
    expect(await safety.familyConsentStatus(as(co))).toMatchObject({
      state: "required",
      blocking: true,
      children: [{ athleteId: child, unlocked: true, pending: true }],
    });
    expect((await give(co)).state).toBe("given");
  });

  it("someone with no child here has nothing to consent for and is never blocked", async () => {
    const s = await safety.familyConsentStatus(as(A.coach));
    expect(s).toMatchObject({ state: "not_needed", blocking: false, children: [] });
    expect((await give(A.coach)).state).toBe("not_needed");
  });
});

describe("re-ask when the version changes", () => {
  it("a yes to an older version asks again and pauses the gated features; nothing is deleted", async () => {
    const { g, ids } = await family(A);
    const [child] = ids as [string];
    await allowEverything(g, child);
    // A yes recorded against the previous version (as if the version was bumped since).
    await withTenant(await getOrm(), A.owner, async (em) => {
      em.create(ConsentRow, {
        id: newPublicId("consentEntry") as never,
        tenantId: A.tenantId as never,
        athleteId: child as never,
        kind: FAMILY_CONSENT_KIND,
        granted: true,
        byUser: g.userID as never,
        byName: "Gina",
        at: new Date(Date.now() - 60_000),
        note: null,
        textVersion: `${LEGAL_VERSION}+2026-01-01.1`,
        channel: "mobile",
      });
      await em.flush();
    });
    expect(await safety.familyConsentStatus(as(g))).toMatchObject({
      state: "ask_again",
      blocking: true,
      given: null,
      children: [{ athleteId: child, unlocked: false, pending: true }],
    });
    expect((await gates(A, [child])).ai).toEqual([]);
    expect((await gates(A, [child])).video).toEqual([]);
    await give(g);
    expect((await gates(A, [child])).video).toEqual([child]);
    expect((await ledger(A, child)).map((r) => r.textVersion)).toEqual([
      `${LEGAL_VERSION}+2026-01-01.1`,
      FAMILY_CONSENT_VERSION,
    ]);
  });
});

describe("withdrawal", () => {
  it("re-blocks the guardian, locks the child and announces it (ids only)", async () => {
    const { g, ids } = await family(A);
    const [child] = ids as [string];
    await allowEverything(g, child);
    await give(g);
    const events = vi.spyOn(consentChanged, "publish");
    const s = await safety.withdrawFamilyConsent(
      { idempotencyKey: idem(), channel: "mobile" },
      as(g),
    );
    expect(s).toMatchObject({
      state: "required",
      blocking: true,
      children: [{ athleteId: child, unlocked: false }],
    });
    expect(await gates(A, [child])).toMatchObject({ ai: [], video: [], skills: [], family: [] });
    expect(events).toHaveBeenCalledWith(
      expect.objectContaining({ athleteId: child, kind: FAMILY_CONSENT_KIND, granted: false }),
    );
    expect((await ledger(A, child)).map((r) => r.granted)).toEqual([true, false]);
  });
});

describe("a support session never gives or withdraws the consent (CTO ruling of 28 Nov 2026)", () => {
  /** The guardian's own session, as an operator acting for them inside a support grant. */
  const supportSession = (a: AuthData): AuthData => ({
    ...a,
    actingFor: {
      operatorUserID: newPublicId("user"),
      grantID: newPublicId("supportGrant"),
      grantScope: "academy",
      sessionID: newPublicId("impersonationSession"),
      special: false,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    },
  });
  const NOT_IN_SESSION = ["permission_denied", "safety_consent_not_in_support_session"];
  /** The family consent's `consent.changed` audit lines published since the spy started. */
  const consentAudits = (audits: ReturnType<typeof spyAudits>) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "consent.changed" && m.target.label === FAMILY_CONSENT_KIND);
  const spyAudits = () => vi.spyOn(auditRecorded, "publish");

  it("giving it is refused and nothing is written; the guardian's own yes still goes through", async () => {
    const { g, ids } = await family(A);
    const child = ids[0];
    if (!child) throw new Error("setup: the family has a child");
    const audits = spyAudits();
    expect(await refusal(give(supportSession(g)))).toEqual(NOT_IN_SESSION);
    expect(await refusal(give(supportSession(g), "console"))).toEqual(NOT_IN_SESSION);
    expect(await ledger(A, child)).toHaveLength(0);
    expect(consentAudits(audits)).toHaveLength(0);
    expect((await gates(A, [child])).family).toEqual([]);
    expect(await safety.familyConsentStatus(as(g))).toMatchObject({
      state: "required",
      blocking: true,
    });

    // The guardian's own call, outside any session, records the yes.
    expect((await give(g)).state).toBe("given");
    expect((await ledger(A, child)).map((r) => [r.byUser, r.granted])).toEqual([[g.userID, true]]);
  });

  it("withdrawing it is refused, nothing is written or announced; the guardian's own withdrawal goes through", async () => {
    const { g, ids } = await family(A);
    const child = ids[0];
    if (!child) throw new Error("setup: the family has a child");
    await give(g);
    const audits = spyAudits();
    const events = vi.spyOn(consentChanged, "publish");
    expect(
      await refusal(
        safety.withdrawFamilyConsent(
          { idempotencyKey: idem(), channel: "mobile" },
          as(supportSession(g)),
        ),
      ),
    ).toEqual(NOT_IN_SESSION);
    expect((await ledger(A, child)).map((r) => r.granted)).toEqual([true]);
    expect(consentAudits(audits)).toHaveLength(0);
    expect(events).not.toHaveBeenCalled();
    expect((await gates(A, [child])).family).toEqual([child]);

    // The guardian's own withdrawal, outside any session, is recorded and announced.
    const own = await safety.withdrawFamilyConsent(
      { idempotencyKey: idem(), channel: "mobile" },
      as(g),
    );
    expect(own.state).toBe("required");
    expect((await ledger(A, child)).map((r) => r.granted)).toEqual([true, false]);
    expect(events).toHaveBeenCalledWith(
      expect.objectContaining({ athleteId: child, kind: FAMILY_CONSENT_KIND, granted: false }),
    );
  });

  it("reading the guardian's consent state in a support session stays allowed", async () => {
    const { g, ids } = await family(A);
    const child = ids[0];
    if (!child) throw new Error("setup: the family has a child");
    const before = await safety.familyConsentStatus(as(supportSession(g)));
    expect(before).toMatchObject({
      state: "required",
      blocking: true,
      children: [{ athleteId: child, unlocked: false, pending: true }],
    });
    await give(g);
    expect(await safety.familyConsentStatus(as(supportSession(g)))).toMatchObject({
      state: "given",
      blocking: false,
      given: { version: FAMILY_CONSENT_VERSION, channel: "mobile" },
      children: [{ athleteId: child, unlocked: true, pending: false }],
    });
  });
});

describe("console: every family's state, read-only, with the Consent Centre report's permission", () => {
  it("staff see families in reach; a guardian can't read it", async () => {
    const { g, ids, kids } = await family(A);
    await give(g, "console");
    const report = await safety.familyConsentReport(as(A.owner));
    expect(report.version).toBe(FAMILY_CONSENT_VERSION);
    const row = report.rows.find((r) => r.guardianUserId === g.userID)!;
    expect(row).toMatchObject({
      state: "given",
      given: { channel: "console", version: FAMILY_CONSENT_VERSION },
      children: [
        {
          athleteId: ids[0],
          athleteName: `${kids[0]!.firstName} ${kids[0]!.lastName}`,
          unlocked: true,
        },
      ],
    });
    expect(report.totals.total).toBe(report.rows.length);
    expect((await refusal(safety.familyConsentReport(as(g))))[0]).toBe("permission_denied");
  });

  it("lists a guardian blocked by a pending child, as the gate counts it; never an archived one", async () => {
    const g = authAs({
      tenantID: A.tenantId,
      grants: [grant("guardian", A.rootPath)],
      name: "Pia Pending",
    });
    const child = async (status: string) => {
      const athleteId = newPublicId("athlete");
      await safety.syncAthlete(
        {
          athleteId,
          scopePath: A.u10.path,
          firstName: `Noor${status}`,
          lastName: "Pending",
          dateOfBirth: `${new Date().getUTCFullYear() - 8}-04-01`,
          athleteUserId: null,
          status,
          guardians: [{ userId: g.userID, name: "Pia Pending", isPrimary: true }],
          teams: [{ teamId: A.u10.id, teamName: "U10 Boys", teamPath: A.u10.path }],
        },
        as(A.owner),
      );
      return athleteId;
    };
    const pending = await child("pending");
    await child("archived");
    // The guardian's own gate blocks them for the pending child.
    expect(await safety.familyConsentStatus(as(g))).toMatchObject({
      state: "required",
      blocking: true,
      children: [{ athleteId: pending, unlocked: false, pending: true }],
    });
    // The console report shows the same family, with the pending child only.
    const row = (await safety.familyConsentReport(as(A.owner))).rows.find(
      (r) => r.guardianUserId === g.userID,
    );
    expect(row).toMatchObject({
      state: "required",
      children: [{ athleteId: pending, unlocked: false }],
    });
  });
});

describe("tenant isolation", () => {
  it("another academy's family consent is never visible, and the session's tenant decides", async () => {
    const { g, ids } = await family(A);
    const [child] = ids as [string];
    // B's console never lists A's family, and B's gate answer about A's child is a plain no.
    const report = await safety.familyConsentReport(as(B.owner));
    expect(report.rows.map((r) => r.guardianUserId)).not.toContain(g.userID);
    expect(report.rows.flatMap((r) => r.children.map((c) => c.athleteId))).not.toContain(child);
    await give(g);
    expect((await safety.familyConsents({ athleteIds: [child] }, as(B.coach))).allowed).toEqual([]);
    // The same person signed in to academy B is no guardian there: nothing to consent for, and a
    // yes given there records nothing for A's child.
    const inB = authAs({
      tenantID: B.tenantId,
      userID: g.userID,
      grants: [grant("guardian", B.rootPath)],
      name: "Gina",
    });
    expect(await safety.familyConsentStatus(as(inB))).toMatchObject({
      state: "not_needed",
      children: [],
    });
    await give(inB);
    expect(await ledger(A, child)).toHaveLength(1);
    expect(
      await withTenant(await getOrm(), B.owner, (em) =>
        em.count(ConsentRow, { kind: FAMILY_CONSENT_KIND, byUser: g.userID as never }),
      ),
    ).toBe(0);
    // Another family's child is not_found in the Consent Centre, as before.
    expect((await refusal(safety.consentCenter({ athleteId: child }, as(B.guardian))))[0]).toBe(
      "not_found",
    );
  });

  it("RLS fail-closed: an unwrapped query sees no family consent row", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    const rows = await conn.execute(
      `SELECT count(*)::int AS n FROM consents WHERE kind = '${FAMILY_CONSENT_KIND}'`,
    );
    expect(rows[0]?.n).toBe(0);
  });
});

describe("nothing carries the consent text or a child's name", () => {
  it("no notification; audit lines and events hold ids, versions and the channel only", async () => {
    const { g, kids } = await family(A, [7, 10]);
    const notify = vi.spyOn(intentsPort, "emit");
    const audits = vi.spyOn(auditRecorded, "publish");
    const events = vi.spyOn(consentChanged, "publish");
    const status = await give(g);
    await safety.withdrawFamilyConsent({ idempotencyKey: idem(), channel: "mobile" }, as(g));
    expect(notify).not.toHaveBeenCalled();
    const consentAudits = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "consent.changed" && m.target.label === FAMILY_CONSENT_KIND);
    expect(consentAudits).toHaveLength(4); // two children, a yes and a withdrawal each
    expect(consentAudits.every((m) => m.actor.userId === g.userID)).toBe(true);
    const carried = JSON.stringify([status, consentAudits, events.mock.calls.map(([m]) => m)]);
    for (const k of kids) {
      expect(carried).not.toContain(k.firstName);
      expect(carried).not.toContain(k.lastName);
    }
    // The words live in the apps' catalogues; only versions and place codes travel.
    for (const word of [
      "Doha, Qatar",
      "Helsinki, Finland",
      "Anthropic",
      "Bedrock",
      "United States",
      "consent text",
    ])
      expect(carried).not.toContain(word);
  });
});

describe("the demo world's families have given the consent (round-2 review)", () => {
  it("every guardian of a child gets a current yes on the seed channel; adults are left out; a rerun records nothing", async () => {
    const D = await careWorld("sfcd");
    const co = authAs({
      tenantID: D.tenantId,
      grants: [grant("guardian", D.rootPath)],
      name: "Co",
    });
    const { g, ids } = await family(D, [9, 20], co);
    const [child, adult] = ids;
    if (!child || !adult) throw new Error("setup: the family has two athletes");
    const first = await safety.seedDemoFamilyConsents(as(D.owner));
    expect(first.recorded).toBeGreaterThanOrEqual(2);
    for (const guardian of [g, co])
      expect(await safety.familyConsentStatus(as(guardian))).toMatchObject({
        state: "given",
        blocking: false,
        children: [{ athleteId: child, unlocked: true, pending: false }],
      });
    expect((await safety.familyConsents({ athleteIds: [child] }, as(D.coach))).allowed).toEqual([
      child,
    ]);
    const rows = await ledger(D, child);
    expect(rows.map((r) => [r.byUser, r.granted, r.textVersion, r.channel]).sort()).toEqual(
      [
        [g.userID, true, FAMILY_CONSENT_VERSION, DEMO_FAMILY_CONSENT_CHANNEL],
        [co.userID, true, FAMILY_CONSENT_VERSION, DEMO_FAMILY_CONSENT_CHANNEL],
      ].sort(),
    );
    // An adult athlete has no family consent to give.
    expect(await ledger(D, adult)).toEqual([]);
    // Idempotent: every yes is current, nothing new.
    expect((await safety.seedDemoFamilyConsents(as(D.owner))).recorded).toBe(0);
    expect(await ledger(D, child)).toHaveLength(2);
    // The seed channel is the ledger's own: no app can send it.
    expect(await refusal(give(g, DEMO_FAMILY_CONSENT_CHANNEL))).toEqual([
      "invalid_argument",
      "safety_family_consent_unknown_channel",
    ]);
  });

  it("records in the caller's academy only: another academy's families are untouched", async () => {
    const D = await careWorld("sfce");
    const [child] = (await family(D)).ids;
    if (!child) throw new Error("setup: the family has a child");
    await safety.seedDemoFamilyConsents(as(A.owner));
    expect(await ledger(D, child)).toEqual([]);
  });
});

describe("a missing or unreadable birth date is not a child (ACA-2584, fails closed)", () => {
  let U: CareWorld;
  beforeAll(async () => {
    U = await careWorld("sfcu");
  });

  const born = (years: number) => `${new Date().getUTCFullYear() - years}-03-01`;
  const withdraw = (g: AuthData) =>
    safety.withdrawFamilyConsent({ idempotencyKey: idem(), channel: "mobile" }, as(g));

  /** A guardian of their own in world U and one athlete per birth date given. */
  async function familyBorn(...dates: string[]) {
    n++;
    const g = authAs({
      tenantID: U.tenantId,
      grants: [grant("guardian", U.rootPath)],
      name: `Una Family${n}`,
    });
    const ids: string[] = [];
    for (const [i, dateOfBirth] of dates.entries()) {
      const id = newPublicId("athlete");
      await syncBorn(g, id, dateOfBirth, i);
      ids.push(id);
    }
    return { g, ids };
  }

  async function syncBorn(g: AuthData, athleteId: string, dateOfBirth: string, i = 0) {
    await safety.syncAthlete(
      {
        athleteId,
        scopePath: U.u10.path,
        firstName: `Noor${n}x${i}`,
        lastName: `Unknown${n}`,
        dateOfBirth,
        athleteUserId: null,
        guardians: [{ userId: g.userID, name: "Una Family", isPrimary: true }],
        teams: [{ teamId: U.u10.id, teamName: "U10 Boys", teamPath: U.u10.path }],
      },
      as(U.owner),
    );
  }

  /** A family consent yes written straight to the ledger, as one recorded before ACA-2584. */
  async function yesBeforeTheFix(g: AuthData, athleteId: string) {
    await withTenant(await getOrm(), U.owner, async (em) => {
      em.create(ConsentRow, {
        id: newPublicId("consentEntry") as never,
        tenantId: U.tenantId as never,
        athleteId: athleteId as never,
        kind: FAMILY_CONSENT_KIND,
        granted: true,
        byUser: g.userID as never,
        byName: "Una Family",
        at: new Date(),
        note: null,
        textVersion: FAMILY_CONSENT_VERSION,
        channel: "mobile",
      });
      await em.flush();
    });
  }

  const off = { ai: [], video: [], skills: [], family: [] };
  const offFor = async (ids: string[]) => {
    const r = await gates(U, ids);
    return { ai: r.ai, video: r.video, skills: r.skills, family: r.family };
  };

  for (const [label, dateOfBirth] of [
    ["no birth date", ""],
    ["an unreadable birth date", "15/01/2015"],
    ["an impossible birth date", "2015-13-45"],
  ] as const)
    it(`${label}: the guardian is refused with safety_consent_age_unreadable, no row, features off`, async () => {
      const { g, ids } = await familyBorn(dateOfBirth);
      const [id] = ids as [string];
      // Not a child: the guardian's gate does not count them, so it never blocks on them.
      expect(await safety.familyConsentStatus(as(g))).toMatchObject({
        state: "not_needed",
        blocking: false,
        children: [],
      });
      expect(await refusal(give(g))).toEqual([
        "failed_precondition",
        "safety_consent_age_unreadable",
      ]);
      expect(await ledger(U, id)).toEqual([]);
      expect(await offFor([id])).toEqual(off);
      // Nor in the console's list of families.
      const report = await safety.familyConsentReport(as(U.owner));
      expect(report.rows.find((r) => r.guardianUserId === g.userID)).toBeUndefined();
    });

  it("a yes recorded before the fix unlocks nothing while the age is unknown, and can still be withdrawn", async () => {
    const { g, ids } = await familyBorn("");
    const [id] = ids as [string];
    await yesBeforeTheFix(g, id);
    expect(await offFor([id])).toEqual(off);
    await withdraw(g);
    expect((await ledger(U, id)).map((r) => r.granted)).toEqual([true, false]);
    // The demo sweep records nothing for them either.
    await safety.seedDemoFamilyConsents(as(U.owner));
    expect((await ledger(U, id)).map((r) => r.granted)).toEqual([true, false]);
  });

  it("once a readable birth date under 18 arrives, the guardian's family consent works", async () => {
    const { g, ids } = await familyBorn("");
    const [id] = ids as [string];
    await syncBorn(g, id, born(10));
    expect(await safety.familyConsentStatus(as(g))).toMatchObject({
      state: "required",
      blocking: true,
      children: [{ athleteId: id, unlocked: false, pending: true }],
    });
    expect((await give(g)).state).toBe("given");
    expect((await ledger(U, id)).map((r) => [r.granted, r.byUser])).toEqual([[true, g.userID]]);
    expect((await offFor([id])).family).toEqual([id]);
  });

  it("18 or over: adult only, the guardian is refused and records nothing", async () => {
    const { g, ids } = await familyBorn(born(20));
    const [id] = ids as [string];
    expect(await refusal(give(g))).toEqual(["failed_precondition", "safety_adult_decides_consent"]);
    expect(await ledger(U, id)).toEqual([]);
    // The adult's own age opens the family gate; no guardian decision is involved.
    expect((await offFor([id])).family).toEqual([id]);
  });

  it("a family with a child and an athlete of unknown age: the child is recorded, the other is not", async () => {
    const { g, ids } = await familyBorn(born(9), "");
    const [child, unknown] = ids as [string, string];
    expect((await safety.familyConsentStatus(as(g))).children.map((c) => c.athleteId)).toEqual([
      child,
    ]);
    expect((await give(g)).state).toBe("given");
    expect((await ledger(U, child)).map((r) => r.granted)).toEqual([true]);
    expect(await ledger(U, unknown)).toEqual([]);
    expect((await offFor([child, unknown])).family).toEqual([child]);
    // The demo sweep leaves the athlete of unknown age alone.
    await safety.seedDemoFamilyConsents(as(U.owner));
    expect(await ledger(U, unknown)).toEqual([]);
  });
});
