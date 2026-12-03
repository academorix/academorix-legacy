import { newPublicId, withTenant } from "@academorix/db";
import {
  AI_CONSENT_TEXT_VERSION,
  AI_NOTICE_VERSION,
  CONSENT_CENTER_KINDS,
  PHOTO_CONSENT_TEXT_VERSION,
  SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
  VIDEO_ANALYSIS_CONSENT_TEXT_VERSION,
} from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { ai, config, safety } from "~encore/clients";

import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { CONSENT_AGE_UNREADABLE } from "#lib/adult-consent";
import { authAs, grant, idem } from "#lib/testing";
import { forgetConsentFeatures } from "../modules/safety/listeners/consent-features.listener";
import {
  ADULT_DECIDES_AI,
  ADULT_DECIDES_CONSENT,
} from "../modules/read_model/services/core.service";
import {
  sessionLaterToday,
  soonSession,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import {
  CaseRow,
  CodeRow,
  ConsentRow,
  CredentialRow,
  StaffRow,
} from "../database/entities/entities";
import {
  onMedicalAccessed,
  runCredentialsFor,
} from "../modules/read_model/actions/internal.action";
import { athleteOwnLoginGate } from "../modules/safety/services/own-login-flag";
import { consentEntries } from "../modules/read_model/functions/views.function";
import { getOrm } from "../database/orm";
import {
  careWorld,
  code,
  dutyCoach,
  giveFamilyConsent,
  inYears,
  settled,
  type CareWorld,
} from "./test-world";

/* Ported from the retired fixture adapter's safety tests, against the real handlers + Postgres. */

let w: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("saf");
  adam = w.u10.athletes[0]!;
  // Adam's family uses the app: the first-use family consent is given (family-consent.test.ts).
  await giveFamilyConsent(w.guardian);
});

/*
 * Owner decision D3 (ACA-2019): the consent centre lists a kind's history only while the feature behind it is on for the
 * academy, read from the flag store (fails closed). A test that reads video analysis or skills challenges history switches
 * those features on for this academy, as consent-features.test.ts does, and clears them afterwards.
 * Rule from 371ceca6a6 "fix(consent): show a consent kind only while its feature is on for the academy (ACA-2019)".
 */
const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
const tenantFlag = async (
  key: "video.analysis" | "video.skillsChallenges",
  value: boolean | null,
) => {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key,
      value,
      reason: "safety test",
    },
    { authData: operator },
  );
  await forgetConsentFeatures(w.tenantId);
};
afterAll(async () => {
  await tenantFlag("video.analysis", null);
  await tenantFlag("video.skillsChallenges", null);
});

/**
 * Turns the academy's own AI switch (Settings → AI) on for the running test and off when it
 * finishes. The "ai" kind shows in the consent centre only while that switch is on: rule from
 * 4726bc54a0 "fix(safety): family ai consent follows the academy's ai switch, not ai.engine"
 * (CTO ruling ACA-2588 / D3), as consent-features.test.ts `academyAi` does.
 */
const academyAiForThisTest = async () => {
  const academyAi = (enabled: boolean) =>
    ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        enabled,
        acceptedNotice: enabled ? AI_NOTICE_VERSION : null,
        monthlyCap: null,
      },
      { authData: w.owner },
    );
  await academyAi(true);
  onTestFinished(async () => {
    await academyAi(false);
  });
};

/**
 * Reads `identity.athleteOwnLogin` as off for the running test and restores the reader when it
 * finishes. R6 (CTO ruling 28 Nov, fd13927cae, ACA-2584) is the rule with the flag off, the
 * production default; with it on (ACA-2775, aff2857eca, on in development) a guardian is refused
 * every kind with the stricter ADULT_DECIDES_CONSENTS and no longer reads, which
 * adult-consent-owner.test.ts covers.
 */
const ownLoginOffForThisTest = () => {
  const was = athleteOwnLoginGate.flag;
  athleteOwnLoginGate.flag = async () => false;
  onTestFinished(() => {
    athleteOwnLoginGate.flag = was;
  });
};

describe("safe pickup", () => {
  it("a one-time code is shown once, stored only as a hash, released once, then refused", async () => {
    const g = { authData: w.guardian };
    const grandpa = await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        name: "Grandpa Yusuf",
        relationship: "grandparent",
        phone: "+971 50 123 4567",
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      g,
    );
    expect(grandpa.state).toBe("active");
    const issued = await safety.issuePickupCode(
      { idempotencyKey: idem(), athleteId: adam, authorisationId: grandpa.id },
      g,
    );
    expect(issued.code).toMatch(/^\d{6}$/);
    expect(issued.forName).toBe("Grandpa Yusuf");

    // Only the keyed hash is in the database; a later read shows a mask.
    const rows = await withTenant(await getOrm(), w.owner, (em) => em.find(CodeRow, {}));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.codeHash).not.toContain(issued.code);
    expect(rows[0]!.codeHash).toHaveLength(64);
    const ov = await safety.pickupOverview({ athleteId: adam }, g);
    expect(ov.codes[0]!.code).toBe(`••••${issued.code.slice(-2)}`);
    expect(ov.people.map((p) => p.name)).toContain("Sara Parent"); // the guardian's own row

    // Later today, not "in 20 minutes": in the last 20 minutes of the academy day that is tomorrow,
    // and the tracker below only reads today's sessions.
    const eventId = await sessionLaterToday(w);
    const coach = { authData: w.headCoach };
    // The desk records the arrival (the coach isn't verified yet in this world).
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "arrived" },
      { authData: w.frontDesk },
    );
    const ok = await safety.verifyPickup(
      { idempotencyKey: idem(), eventId, presented: { kind: "code", code: issued.code } },
      coach,
    );
    expect(ok).toMatchObject({ outcome: "released", athleteId: adam, alerted: false });
    expect(ok.collector?.name).toBe("Grandpa Yusuf");
    const again = await safety.verifyPickup(
      {
        idempotencyKey: idem(),
        eventId,
        athleteId: adam,
        presented: { kind: "code", code: issued.code },
      },
      coach,
    );
    expect(again.outcome).toBe("blocked");
    expect(again.reason).toBe("That code is used");

    const tracker = await safety.sessionTracker({ athleteId: adam }, g);
    expect(tracker.stage).toBe("picked_up");
    expect(tracker.pickedUpBy).toMatch(/^Grandpa \(code\)/);
  });

  it("an expired code and an unknown person are blocked, recorded and alerted", async () => {
    const g = { authData: w.guardian };
    const issued = await safety.issuePickupCode(
      { idempotencyKey: idem(), athleteId: adam, authorisationId: null },
      g,
    );
    await withTenant(await getOrm(), w.owner, (em) =>
      em.execute(
        "UPDATE pickup_codes SET expires_at = now() - interval '1 minute' WHERE code_hint = ?",
        [issued.code.slice(-2)],
      ),
    );
    const eventId = await soonSession(w, 25);
    const coach = { authData: w.headCoach };
    const expired = await safety.verifyPickup(
      {
        idempotencyKey: idem(),
        eventId,
        athleteId: adam,
        presented: { kind: "code", code: issued.code },
      },
      coach,
    );
    expect(expired).toMatchObject({ outcome: "blocked", reason: "That code is expired" });
    const unknown = await safety.verifyPickup(
      {
        idempotencyKey: idem(),
        eventId,
        athleteId: adam,
        presented: { kind: "unknown", description: "Man in a red cap" },
      },
      coach,
    );
    expect(unknown).toMatchObject({ outcome: "blocked", alerted: true });
    expect(unknown.pickupEvent?.collectorName).toBe("Man in a red cap");
    const ov = await safety.pickupOverview({ athleteId: adam }, g);
    expect(ov.history.some((h) => h.method === "unknown" && h.outcome === "blocked")).toBe(true);
  });

  it("a non-guardian on the list still needs today's code", async () => {
    const g = { authData: w.guardian };
    const driver = await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        name: "Driver Ali",
        relationship: "driver",
        phone: null,
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      g,
    );
    const eventId = await soonSession(w, 28);
    const r = await safety.verifyPickup(
      {
        idempotencyKey: idem(),
        eventId,
        athleteId: adam,
        presented: { kind: "person", authorisationId: driver.id },
      },
      { authData: w.headCoach },
    );
    expect(r.outcome).toBe("blocked");
    expect(r.reason).toMatch(/needs today's pickup code/);
  });

  it("another family and an unrelated coach can't reach the pickup list", async () => {
    expect(
      await code(safety.pickupOverview({ athleteId: adam }, { authData: w.otherGuardian })),
    ).toBe("not_found");
    expect(
      await code(
        safety.issuePickupCode(
          { idempotencyKey: idem(), athleteId: adam, authorisationId: null },
          { authData: w.otherGuardian },
        ),
      ),
    ).toBe("not_found");
    // A U10 coach can't verify a pickup at a U12 session.
    const u12Session = await soonSession(w, 25, { teamId: w.u12.id });
    expect(
      await code(
        safety.verifyPickup(
          {
            idempotencyKey: idem(),
            eventId: u12Session,
            athleteId: w.u12.athletes[0]!,
            presented: { kind: "code", code: "482913" },
          },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
  });

  it("adds and revokes a pickup person; revoking cancels their live codes", async () => {
    const g = { authData: w.guardian };
    const person = {
      athleteId: adam,
      relationship: "nanny",
      phone: "+971 50 999 8888",
      photoRef: null,
      validFrom: "2026-09-01",
      validUntil: null,
      days: null,
    };
    expect(
      await code(safety.savePickupPerson({ ...person, idempotencyKey: idem(), name: "X" }, g)),
    ).toBe("invalid_argument");
    const nanny = await safety.savePickupPerson(
      { ...person, idempotencyKey: idem(), name: "Maria Santos" },
      g,
    );
    expect(nanny.state).toBe("active");
    const issued = await safety.issuePickupCode(
      { idempotencyKey: idem(), athleteId: adam, authorisationId: nanny.id },
      g,
    );
    expect(issued).toMatchObject({ state: "live", forName: "Maria Santos" });
    await safety.revokePickupPerson({ idempotencyKey: idem(), id: nanny.id }, g);
    const after = await safety.pickupOverview({ athleteId: adam }, g);
    expect(after.people.some((x) => x.id === nanny.id)).toBe(false);
    expect(after.codes.find((x) => x.codeId === issued.codeId)?.state).toBe("cancelled");
  });
});

describe("consent center + access log", () => {
  it("keeps an append-only history; the latest decision wins", async () => {
    const g = { authData: w.guardian };
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "photo", granted: true },
      g,
    );
    const v = await safety.setConsent(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        kind: "photo",
        granted: false,
        note: "Changed my mind",
      },
      g,
    );
    expect(v.current.photo.granted).toBe(false);
    expect(v.history.filter((h) => h.kind === "photo")).toHaveLength(2);
    expect(
      await code(
        safety.setConsent({ idempotencyKey: idem(), athleteId: adam, kind: "x", granted: true }, g),
      ),
    ).toBe("invalid_argument");
  });

  it("MB-3: an accept given against a wording the person was not shown is refused and records nothing; a withdrawal never is", async () => {
    const g = { authData: w.guardian };
    const aiRows = async () =>
      (await safety.consentCenter({ athleteId: adam }, g)).history.filter((h) => h.kind === "ai")
        .length;
    const before = await aiRows();
    // The version the app showed is not the current one: the accept is refused, nothing recorded.
    expect(
      await code(
        safety.setConsent(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            kind: "ai",
            granted: true,
            shownTextVersion: "1999-01-01.0",
          },
          g,
        ),
      ),
    ).toBe("failed_precondition");
    expect(await aiRows()).toBe(before);
    // An app that does not say which version it showed is given the current one, as before.
    const v = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted: true },
      g,
    );
    expect(v.history.filter((h) => h.kind === "ai").every((h) => h.textVersion !== null)).toBe(
      true,
    );
    // A withdrawal is never refused, even with a wording version that is out of date.
    const out = await safety.setConsent(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        kind: "ai",
        granted: false,
        shownTextVersion: "1999-01-01.0",
      },
      g,
    );
    expect(out.current.ai.granted).toBe(false);
  });

  it("AI consent (C9): opt-in, read by the assistant, withdrawal applies to the next read", async () => {
    const g = { authData: w.guardian };
    const asCoach = { authData: w.coach };
    // No decision = not allowed.
    expect((await safety.aiConsents({ athleteIds: [adam] }, asCoach)).allowed).toEqual([]);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted: true },
      g,
    );
    expect((await safety.aiConsents({ athleteIds: [adam] }, asCoach)).allowed).toEqual([adam]);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted: false },
      g,
    );
    expect((await safety.aiConsents({ athleteIds: [adam] }, asCoach)).allowed).toEqual([]);
    // Someone who is neither the guardian nor the (adult) athlete can't decide it.
    expect(
      await code(
        safety.setConsent(
          { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted: true },
          asCoach,
        ),
      ),
    ).toBe("not_found");
  });

  it("video analysis consent (ADR 0041): opt-in, its own kind, withdrawal applies to the next read", async () => {
    const g = { authData: w.guardian };
    const asCoach = { authData: w.coach };
    expect((await safety.videoConsents({ athleteIds: [adam] }, asCoach)).allowed).toEqual([]);
    // Photo, video and AI consent do not stand in for it.
    for (const kind of ["photo", "video", "ai"])
      await safety.setConsent({ idempotencyKey: idem(), athleteId: adam, kind, granted: true }, g);
    expect((await safety.videoConsents({ athleteIds: [adam] }, asCoach)).allowed).toEqual([]);
    const v = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "video_analysis", granted: true },
      g,
    );
    expect(v.current.video_analysis.granted).toBe(true);
    expect((await safety.videoConsents({ athleteIds: [adam] }, asCoach)).allowed).toEqual([adam]);
    // A child also needs the `video` yes (they may appear in coaching video).
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "video", granted: false },
      g,
    );
    expect((await safety.videoConsents({ athleteIds: [adam] }, asCoach)).allowed).toEqual([]);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "video", granted: true },
      g,
    );
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "video_analysis", granted: false },
      g,
    );
    expect((await safety.videoConsents({ athleteIds: [adam] }, asCoach)).allowed).toEqual([]);
    // Neither a coach nor an under-18 athlete decides it.
    expect(
      await code(
        safety.setConsent(
          { idempotencyKey: idem(), athleteId: adam, kind: "video_analysis", granted: true },
          asCoach,
        ),
      ),
    ).toBe("not_found");
    const teenId = w.teenAthleteId;
    expect(
      await code(
        safety.setConsent(
          { idempotencyKey: idem(), athleteId: teenId, kind: "video_analysis", granted: true },
          { authData: w.teen },
        ),
      ),
    ).toBe("not_found");
    expect(await code(safety.videoConsents({ athleteIds: ["nope"] }, asCoach))).toBe("ok");
  });

  it("skills challenges consent: its own kind; video analysis doesn't stand in for it", async () => {
    const g = { authData: w.guardian };
    const asCoach = { authData: w.coach };
    const allowed = async () =>
      (await safety.skillsConsents({ athleteIds: [adam] }, asCoach)).allowed;
    // Adam has video and (from the test above, withdrawn) video analysis decisions: no skills yes.
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "video_analysis", granted: true },
      g,
    );
    expect(await allowed()).toEqual([]);
    const v = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "skills_challenges", granted: true },
      g,
    );
    expect(v.current.skills_challenges.granted).toBe(true);
    expect(await allowed()).toEqual([adam]);
    // A child also needs `video`.
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "video", granted: false },
      g,
    );
    expect(await allowed()).toEqual([]);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "video", granted: true },
      g,
    );
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "skills_challenges", granted: false },
      g,
    );
    expect(await allowed()).toEqual([]);
    expect(
      await code(
        safety.setConsent(
          { idempotencyKey: idem(), athleteId: adam, kind: "skills_challenges", granted: true },
          asCoach,
        ),
      ),
    ).toBe("not_found");
    const report = await safety.consentReport({ authData: w.owner });
    expect(report.totals.skills_challenges.total).toBeGreaterThan(0);
  });

  it("video analysis and skills decisions record the wording they were given against", async () => {
    await tenantFlag("video.analysis", true);
    await tenantFlag("video.skillsChallenges", true);
    const g = { authData: w.guardian };
    const id = newPublicId("athlete");
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: w.u10.path,
        firstName: "Lina",
        lastName: "Version",
        dateOfBirth: `${new Date().getUTCFullYear() - 10}-03-01`,
        athleteUserId: null,
        guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
        teams: [],
      },
      { authData: w.owner },
    );
    const decide = (kind: string, granted: boolean) =>
      safety.setConsent({ idempotencyKey: idem(), athleteId: id, kind, granted }, g);
    const rowsOf = async (kind: string) =>
      (await safety.consentCenter({ athleteId: id }, g)).history.filter((h) => h.kind === kind);
    // A yes to the old "Video stays in the UAE" wording, given before versions were kept.
    await withTenant(await getOrm(), w.owner, async (em) => {
      em.create(ConsentRow, {
        id: newPublicId("consentEntry") as never,
        tenantId: w.tenantId as never,
        athleteId: id as never,
        kind: "video_analysis",
        granted: true,
        byUser: w.guardian.userID as never,
        byName: "Sara Parent",
        at: new Date(Date.now() - 60_000),
        note: null,
        textVersion: null,
      });
      await em.flush();
    });
    expect((await rowsOf("video_analysis")).map((h) => h.textVersion)).toEqual([null]);
    // The same yes to the new wording is a new decision, recorded with its version.
    await decide("video_analysis", true);
    expect((await rowsOf("video_analysis")).map((h) => [h.granted, h.textVersion])).toEqual([
      [true, VIDEO_ANALYSIS_CONSENT_TEXT_VERSION],
      [true, null],
    ]);
    // The same answer to the same words is not recorded again; a withdrawal is versioned.
    await decide("video_analysis", true);
    expect(await rowsOf("video_analysis")).toHaveLength(2);
    await decide("video_analysis", false);
    expect((await rowsOf("video_analysis"))[0]).toMatchObject({
      granted: false,
      textVersion: VIDEO_ANALYSIS_CONSENT_TEXT_VERSION,
    });
    await decide("skills_challenges", true);
    expect((await rowsOf("skills_challenges")).map((h) => h.textVersion)).toEqual([
      SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
    ]);
    // Photo is versioned since ACA-1883; an unversioned kind records none.
    await decide("photo", true);
    expect((await rowsOf("photo")).map((h) => h.textVersion)).toEqual([PHOTO_CONSENT_TEXT_VERSION]);
    await decide("video", true);
    expect((await rowsOf("video")).map((h) => h.textVersion)).toEqual([null]);

    // D3, hidden, never cleared: with video analysis off the history leaves its lines out, while the stored answer still
    // stands, and switching it back on shows every line again (371ceca6a6 "fix(consent): show a consent kind only while
    // its feature is on for the academy (ACA-2019)").
    await tenantFlag("video.analysis", false);
    const hidden = await safety.consentCenter({ athleteId: id }, g);
    expect(hidden.visibleKinds).not.toContain("video_analysis");
    expect(hidden.history.some((h) => h.kind === "video_analysis")).toBe(false);
    expect(hidden.current.video_analysis.granted).toBe(false);
    await tenantFlag("video.analysis", true);
    expect((await rowsOf("video_analysis")).map((h) => [h.granted, h.textVersion])).toEqual([
      [false, VIDEO_ANALYSIS_CONSENT_TEXT_VERSION],
      [true, VIDEO_ANALYSIS_CONSENT_TEXT_VERSION],
      [true, null],
    ]);
  });

  it("a yes to an older wording asks again for ai, video_analysis and skills_challenges (ACA-2125)", async () => {
    const g = { authData: w.guardian };
    const asCoach = { authData: w.coach };
    const gates = {
      ai: (ids: string[]) => safety.aiConsents({ athleteIds: ids }, asCoach),
      video_analysis: (ids: string[]) => safety.videoConsents({ athleteIds: ids }, asCoach),
      skills_challenges: (ids: string[]) => safety.skillsConsents({ athleteIds: ids }, asCoach),
    } as const;
    const current = {
      ai: AI_CONSENT_TEXT_VERSION,
      video_analysis: VIDEO_ANALYSIS_CONSENT_TEXT_VERSION,
      skills_challenges: SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
    } as const;
    for (const kind of ["ai", "video_analysis", "skills_challenges"] as const) {
      const id = newPublicId("athlete");
      await safety.syncAthlete(
        {
          athleteId: id,
          scopePath: w.u10.path,
          firstName: "Lina",
          lastName: "Again",
          dateOfBirth: `${new Date().getUTCFullYear() - 10}-03-01`,
          athleteUserId: null,
          guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
          teams: [],
        },
        { authData: w.owner },
      );
      await giveFamilyConsent(w.guardian); // the new child too
      // A child's video analysis and skills challenges also need the `video` yes.
      await safety.setConsent(
        { idempotencyKey: idem(), athleteId: id, kind: "video", granted: true },
        g,
      );
      // The guardian's yes was given against the wording before ACA-2125.
      await withTenant(await getOrm(), w.owner, async (em) => {
        em.create(ConsentRow, {
          id: newPublicId("consentEntry") as never,
          tenantId: w.tenantId as never,
          athleteId: id as never,
          kind,
          granted: true,
          byUser: w.guardian.userID as never,
          byName: "Sara Parent",
          at: new Date(Date.now() - 60_000),
          note: null,
          textVersion: "2026-11-13.1",
        });
        await em.flush();
      });
      const rowsOf = async () =>
        withTenant(await getOrm(), w.owner, (em) =>
          em.find(ConsentRow, { athleteId: id as never, kind }, { orderBy: { at: "asc" } }),
        );
      // Paused: the gate says no, the app is told to ask again, and the old row stays.
      expect((await gates[kind]([id])).allowed, kind).toEqual([]);
      const centre = await safety.consentCenter({ athleteId: id }, g);
      expect(centre.current[kind], kind).toMatchObject({
        granted: true,
        askAgain: true,
        textVersion: "2026-11-13.1",
      });
      expect(
        (await rowsOf()).map((r) => [r.granted, r.textVersion]),
        kind,
      ).toEqual([[true, "2026-11-13.1"]]);
      // The guardian answers again on the next open: allowed again; both rows are history.
      const again = await safety.setConsent(
        { idempotencyKey: idem(), athleteId: id, kind, granted: true },
        g,
      );
      expect(again.current[kind], kind).toMatchObject({ granted: true, askAgain: false });
      expect((await gates[kind]([id])).allowed, kind).toEqual([id]);
      expect(
        (await rowsOf()).map((r) => [r.granted, r.textVersion]),
        kind,
      ).toEqual([
        [true, "2026-11-13.1"],
        [true, current[kind]],
      ]);
    }
  });

  it("each AI decision records the wording it was given against (A9); other kinds none", async () => {
    // Drift (A9): "ai" history shows only while the academy's AI is on (4726bc54a0, ACA-2588).
    await academyAiForThisTest();
    const g = { authData: w.guardian };
    const id = newPublicId("athlete");
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: w.u10.path,
        firstName: "Lina",
        lastName: "Version",
        dateOfBirth: `${new Date().getUTCFullYear() - 10}-03-01`,
        athleteUserId: null,
        guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
        teams: [],
      },
      { authData: w.owner },
    );
    const decide = (kind: string, granted: boolean) =>
      safety.setConsent({ idempotencyKey: idem(), athleteId: id, kind, granted }, g);
    const aiRows = async () =>
      (await safety.consentCenter({ athleteId: id }, g)).history.filter((h) => h.kind === "ai");

    // A yes given before versions were kept: the column is null on the old row.
    await withTenant(await getOrm(), w.owner, async (em) => {
      em.create(ConsentRow, {
        id: newPublicId("consentEntry") as never,
        tenantId: w.tenantId as never,
        athleteId: id as never,
        kind: "ai",
        granted: true,
        byUser: w.guardian.userID as never,
        byName: "Sara Parent",
        at: new Date(Date.now() - 60_000),
        note: null,
        textVersion: null,
      });
      await em.flush();
    });
    expect((await aiRows()).map((h) => h.textVersion)).toEqual([null]);
    // A yes to older words is "ask again" (ACA-2125): AI is paused for the child until answered.
    expect((await safety.aiConsents({ athleteIds: [id] }, { authData: w.coach })).allowed).toEqual(
      [],
    );

    // The same yes to the new wording is a new decision, recorded with its version.
    let rows = (await decide("ai", true)).history.filter((h) => h.kind === "ai");
    expect(rows.map((h) => [h.granted, h.textVersion])).toEqual([
      [true, AI_CONSENT_TEXT_VERSION],
      [true, null],
    ]);
    // The same answer to the same words is not recorded again.
    await decide("ai", true);
    expect(await aiRows()).toHaveLength(2);
    // A withdrawal is recorded with the version too.
    rows = (await decide("ai", false)).history.filter((h) => h.kind === "ai");
    expect(rows[0]).toMatchObject({ granted: false, textVersion: AI_CONSENT_TEXT_VERSION });
    expect(rows).toHaveLength(3);
    // A kind without a versioned text records none (photo carries its own since ACA-1883).
    const video = (await decide("video", true)).history.find((h) => h.kind === "video");
    expect(video?.textVersion).toBeNull();
    // Stored on the row itself, so it survives any wire change.
    const stored = await withTenant(await getOrm(), w.owner, (em) =>
      em.find(ConsentRow, { athleteId: id as never, kind: "ai" }, { orderBy: { at: "asc" } }),
    );
    expect(stored.map((r) => r.textVersion)).toEqual([
      null,
      AI_CONSENT_TEXT_VERSION,
      AI_CONSENT_TEXT_VERSION,
    ]);
  });

  it("AI consent from 18: the athlete decides, not the guardian; under 18 the guardian (review F12)", async () => {
    // Drift (F12): R6's message (fd13927cae) is the flag-off rule; flag on is aff2857eca, ACA-2775.
    ownLoginOffForThisTest();
    const adultUser = authAs({
      tenantID: w.tenantId,
      grants: [grant("athlete", w.rootPath)],
      name: "Rami Adult",
    });
    const adult = newPublicId("athlete");
    await safety.syncAthlete(
      {
        athleteId: adult,
        scopePath: w.u10.path,
        firstName: "Rami",
        lastName: "Adult",
        dateOfBirth: `${new Date().getUTCFullYear() - 20}-01-15`,
        athleteUserId: adultUser.userID,
        guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: false }],
        teams: [],
      },
      { authData: w.owner },
    );
    const decide = (who: typeof w.guardian, athleteId: string, kind: string, granted = true) =>
      safety.setConsent({ idempotencyKey: idem(), athleteId, kind, granted }, { authData: who });
    // The guardian can't decide AI for an adult…
    await expect(decide(w.guardian, adult, "ai")).rejects.toMatchObject({
      code: "failed_precondition",
      message: ADULT_DECIDES_AI,
    });
    // …nor (R6, CTO ruling 28 Nov) any other kind: from 18 the athlete decides them all.
    await expect(decide(w.guardian, adult, "photo")).rejects.toMatchObject({
      code: "failed_precondition",
      message: ADULT_DECIDES_CONSENT,
    });
    // The adult athlete decides their own AI, and every other kind too.
    expect(await code(decide(adultUser, adult, "ai"))).toBe("ok");
    expect(
      (await safety.aiConsents({ athleteIds: [adult] }, { authData: w.coach })).allowed,
    ).toEqual([adult]);
    expect(await code(decide(adultUser, adult, "photo"))).toBe("ok");
    // An athlete under 18 can't decide their own AI (their guardian does).
    expect(await code(decide(w.teen, w.teenAthleteId, "ai"))).toBe("not_found");
  });

  it("AI consent: a guardian's yes lapses on the 18th birthday; then only the athlete's own counts (review R2)", async () => {
    const athleteUser = authAs({
      tenantID: w.tenantId,
      grants: [grant("athlete", w.rootPath)],
      name: "Noor Teen",
    });
    const id = newPublicId("athlete");
    const now = new Date();
    /** The date of birth of someone whose 18th birthday is `days` from today (negative: past). */
    const dob = (days: number) =>
      new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate() + days))
        .toISOString()
        .slice(0, 10);
    const sync = (dateOfBirth: string) =>
      safety.syncAthlete(
        {
          athleteId: id,
          scopePath: w.u10.path,
          firstName: "Noor",
          lastName: "Teen",
          dateOfBirth,
          athleteUserId: athleteUser.userID,
          guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
          teams: [],
        },
        { authData: w.owner },
      );
    const decide = (who: typeof w.guardian, granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: id, kind: "ai", granted },
        { authData: who },
      );
    const allowed = async () =>
      (await safety.aiConsents({ athleteIds: [id] }, { authData: w.coach })).allowed;
    const decideKind = (who: typeof w.guardian, kind: string, granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: id, kind, granted },
        { authData: who },
      );
    const history = async () =>
      withTenant(await getOrm(), w.owner, (em) => consentEntries(em, [id]));

    // 17, the birthday ten days away: the guardian decides, and their yes counts.
    await sync(dob(10));
    await giveFamilyConsent(w.guardian); // the family consent covers the child under 18
    await decide(w.guardian, true);
    await decideKind(w.guardian, "video_analysis", true);
    expect(await allowed()).toEqual([id]);

    // Ten days after the 18th birthday: the guardian's yes no longer counts, and the athlete
    // hasn't decided, so the answer is no — in the assistant's check and in their Consent Centre.
    await sync(dob(-10));
    expect(await allowed()).toEqual([]);
    const centre = await safety.consentCenter({ athleteId: id }, { authData: athleteUser });
    expect(centre.current.ai.granted).toBe(false);

    // Their own yes counts (recorded although the guardian's lapsed yes is the latest row), and
    // their own no takes it back.
    await decide(athleteUser, true);
    expect(await allowed()).toEqual([id]);
    await decide(athleteUser, false);
    expect(await allowed()).toEqual([]);

    // CTO ruling (FIG-88, 28 Nov): from 18 the athlete's own decision supersedes the guardian's
    // childhood decision for that kind, and the history records it on their first own decision
    // (the superseded decision's id only, no name); a later own decision supersedes nothing more.
    const rows = await history();
    const guardianAi = rows.find((e) => e.kind === "ai" && e.by === w.guardian.userID);
    const ownAi = rows.filter((e) => e.kind === "ai" && e.by === athleteUser.userID);
    expect(guardianAi).toBeDefined();
    expect(ownAi.find((e) => e.granted)?.supersedes).toBe(guardianAi?.id);
    expect(ownAi.find((e) => !e.granted)?.supersedes ?? null).toBeNull();

    // Video analysis: the guardian's yes from their childhood counts until the athlete decides…
    expect(
      (await safety.consentCenter({ athleteId: id }, { authData: athleteUser })).current
        .video_analysis.granted,
    ).toBe(true);
    // …and the athlete's own no supersedes it, recorded in the history.
    const audits = vi.spyOn(auditRecorded, "publish");
    const own = await decideKind(athleteUser, "video_analysis", false);
    const changed = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.action === "consent.changed" && m.target.id === id)
      .flatMap((m) => m.changes ?? []);
    audits.mockRestore();
    expect(own.current.video_analysis).toMatchObject({ granted: false, basis: "person" });
    const guardianVa = (await history()).find(
      (e) => e.kind === "video_analysis" && e.by === w.guardian.userID,
    );
    const ownVa = (await history()).find(
      (e) => e.kind === "video_analysis" && e.by === athleteUser.userID,
    );
    expect(ownVa?.supersedes).toBe(guardianVa?.id);
    // The audit names the superseded decision by id only.
    expect(changed).toContainEqual(
      expect.objectContaining({ field: "supersedesGuardianDecision", after: guardianVa?.id }),
    );
  });

  it("R6 (CTO ruling, 28 Nov): from 18 a guardian decides nothing new on any kind; their childhood answer stands until the adult answers, who is asked", async () => {
    // Drift (R6): fd13927cae is the flag-off rule; flag on is aff2857eca (ACA-2775), tested apart.
    ownLoginOffForThisTest();
    const athleteUser = authAs({
      tenantID: w.tenantId,
      grants: [grant("athlete", w.rootPath)],
      name: "Lina Grown",
    });
    const id = newPublicId("athlete");
    const now = new Date();
    /** The date of birth of someone whose 18th birthday is `days` from today (negative: past). */
    const dob = (days: number) =>
      new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate() + days))
        .toISOString()
        .slice(0, 10);
    const sync = (dateOfBirth: string) =>
      safety.syncAthlete(
        {
          athleteId: id,
          scopePath: w.u10.path,
          firstName: "Lina",
          lastName: "Grown",
          dateOfBirth,
          athleteUserId: athleteUser.userID,
          guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
          teams: [],
        },
        { authData: w.owner },
      );
    const decide = (who: typeof w.guardian, kind: string, granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: id, kind, granted },
        { authData: who },
      );
    const photoAllowed = async () =>
      (await safety.photoConsents({ athleteIds: [id] }, { authData: w.coach })).allowed;
    const medicalSharing = async () =>
      (await safety.careContext({ athleteIds: [id] }, { authData: w.owner })).athletes.find(
        (x) => x.id === id,
      )?.medicalSharing;
    const history = async () =>
      withTenant(await getOrm(), w.owner, (em) => consentEntries(em, [id]));

    // 17: the guardian decides photo, transport and medical sharing.
    await sync(dob(10));
    for (const kind of ["photo", "transport", "medical_sharing"])
      await decide(w.guardian, kind, true);

    // 18: the guardian's NEW decision is refused on every kind, whatever the answer.
    await sync(dob(-10));
    for (const kind of CONSENT_CENTER_KINDS)
      for (const granted of [true, false])
        await expect(decide(w.guardian, kind, granted), `${kind} ${granted}`).rejects.toMatchObject(
          {
            code: "failed_precondition",
            message: kind === "ai" ? ADULT_DECIDES_AI : ADULT_DECIDES_CONSENT,
          },
        );
    expect((await history()).filter((e) => e.by === w.guardian.userID)).toHaveLength(3);

    // The childhood answers still count until the adult answers.
    expect(await photoAllowed()).toEqual([id]);
    expect(
      (await safety.photoConsents({ athleteIds: [id] }, { authData: w.coach })).declined,
    ).toEqual([]);
    expect(await medicalSharing()).toBe(true);
    const asGuardian = await safety.consentCenter({ athleteId: id }, { authData: w.guardian });
    expect(asGuardian).toMatchObject({ viewer: "guardian", canDecide: false });
    expect(asGuardian.current.transport).toMatchObject({ granted: true, byName: "Sara Parent" });

    // The adult is asked: their own Consent Centre marks every kind they have not answered.
    const asked = await safety.consentCenter({ athleteId: id }, { authData: athleteUser });
    expect(asked).toMatchObject({ viewer: "self", canDecide: true });
    for (const kind of CONSENT_CENTER_KINDS)
      expect(asked.current[kind].adultToAnswer, kind).toBe(true);

    // The adult's first answer supersedes the guardian's, is recorded and names it by id.
    const photoNo = await decide(athleteUser, "photo", false);
    expect(photoNo.current.photo).toMatchObject({
      granted: false,
      basis: "person",
      adultToAnswer: false,
    });
    expect(await photoAllowed()).toEqual([]);
    // ACA-867: a photo "no" is named as declined (Media day reads Declined, never waiting).
    expect(
      (await safety.photoConsents({ athleteIds: [id] }, { authData: w.coach })).declined,
    ).toEqual([id]);
    const sameYes = await decide(athleteUser, "transport", true);
    expect(sameYes.current.transport).toMatchObject({ granted: true, adultToAnswer: false });
    await decide(athleteUser, "medical_sharing", false);
    expect(await medicalSharing()).toBe(false);
    const rows = await history();
    for (const kind of ["photo", "transport", "medical_sharing"]) {
      const guardian = rows.find((e) => e.kind === kind && e.by === w.guardian.userID);
      const own = rows.find((e) => e.kind === kind && e.by === athleteUser.userID);
      expect(own, kind).toMatchObject({ byAthlete: true, supersedes: guardian?.id });
      expect(guardian?.byAthlete).toBe(false);
    }
    // Kinds the adult has answered are no longer asked; the rest still are.
    const after = await safety.consentCenter({ athleteId: id }, { authData: athleteUser });
    expect(after.current.photo.adultToAnswer).toBe(false);
    expect(after.current.marketing.adultToAnswer).toBe(true);
    // The guardian is still refused afterwards.
    expect(await code(decide(w.guardian, "photo", true))).toBe("failed_precondition");
  });

  it("R6, unknown birth date (ACA-2584): canDecide is false and every new guardian decision is refused (fails closed); a child's guardian decides", async () => {
    ownLoginOffForThisTest();
    const id = newPublicId("athlete");
    const sync = (dateOfBirth: string) =>
      safety.syncAthlete(
        {
          athleteId: id,
          scopePath: w.u10.path,
          firstName: "Noor",
          lastName: "Unknown",
          dateOfBirth,
          guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
          teams: [],
        },
        { authData: w.owner },
      );
    const decide = (kind: string, granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: id, kind, granted },
        { authData: w.guardian },
      );
    const history = async () =>
      withTenant(await getOrm(), w.owner, (em) => consentEntries(em, [id]));

    // No birth date, then an unreadable one: the guardian reads but decides nothing, on any kind.
    for (const dateOfBirth of ["", "15/01/2015"]) {
      await sync(dateOfBirth);
      const centre = await safety.consentCenter({ athleteId: id }, { authData: w.guardian });
      expect(centre, dateOfBirth).toMatchObject({ viewer: "guardian", canDecide: false });
      for (const kind of CONSENT_CENTER_KINDS)
        await expect(decide(kind, true), `${dateOfBirth} ${kind}`).rejects.toMatchObject({
          code: "failed_precondition",
          message: CONSENT_AGE_UNREADABLE,
        });
      expect(await history()).toEqual([]);
    }

    // Under 18 by a readable birth date: the guardian decides, and the view says so.
    await sync(inYears(-10));
    expect(await safety.consentCenter({ athleteId: id }, { authData: w.guardian })).toMatchObject({
      viewer: "guardian",
      canDecide: true,
    });
    expect(await code(decide("photo", true))).toBe("ok");
  });

  it("medical reads reach the family's log; safeguarding reads never do", async () => {
    await onMedicalAccessed({
      version: 1,
      dedupeKey: "t1",
      tenantId: w.tenantId,
      athleteId: adam,
      actorUserId: w.headCoach.userID,
      actorName: "Omar Head",
      actorRole: "head_coach",
      reason: "On duty — Training",
      eventId: null,
      occurredAt: new Date().toISOString(),
    });
    const log = await safety.accessLog({ athleteId: adam }, { authData: w.guardian });
    expect(
      log.entries.some((e) => e.resource === "medical_card" && e.actorName === "Omar Head"),
    ).toBe(true);
    expect(log.summary[0]?.actorName).toBeDefined();
  });

  it("each medical opening is a line; the same line again is not (ACA-3500 f7)", async () => {
    const line = (dedupeKey: string, reason: string) =>
      onMedicalAccessed({
        version: 1,
        dedupeKey,
        tenantId: w.tenantId,
        athleteId: adam,
        actorUserId: w.medic.userID,
        actorName: "Noor Medic",
        actorRole: "medical",
        reason,
        eventId: null,
        occurredAt: new Date().toISOString(),
      });
    const lines = async (reason: string) =>
      (await safety.accessLog({ athleteId: adam }, { authData: w.guardian })).entries.filter(
        (e) => e.actorUserId === w.medic.userID && e.reason === reason,
      ).length;
    await line("f7-1", "Medical staff · Pre-session check (f7)");
    // Another reason minutes later is another opening: the family sees why, both times.
    await line("f7-2", "Medical staff · Emergency (f7)");
    // A redelivery (or the same reason again inside 10 minutes) is the same line.
    await line("f7-2", "Medical staff · Emergency (f7)");
    expect(await lines("Medical staff · Pre-session check (f7)")).toBe(1);
    expect(await lines("Medical staff · Emergency (f7)")).toBe(1);
  });
});

describe("safeguarding (DSL rota only)", () => {
  let caseId = "";
  it("a coach raises a concern and gets a receipt only", async () => {
    const r = await safety.raiseConcern(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        category: "welfare",
        severity: "high",
        summary: "Arrived hungry three sessions in a row and very tired.",
      },
      { authData: w.headCoach },
    );
    expect(r.reference).toMatch(/^SG-\d{4}-\d{3}$/);
    expect(r.routedTo).toBe("Dana DSL");
    expect(await code(safety.safeguardingCases({ authData: w.headCoach }))).toBe(
      "permission_denied",
    );
    const q = await safety.safeguardingCases({ authData: w.dsl });
    expect(q.queue).toHaveLength(1);
    caseId = q.queue[0]!.id;
  });

  it("owner and admin can't read the case log or a case", async () => {
    for (const who of [w.owner, w.admin]) {
      expect(await code(safety.safeguardingCases({ authData: who }))).toBe("permission_denied");
      expect(await code(safety.safeguardingCase({ id: caseId }, { authData: who }))).toBe(
        "not_found",
      );
    }
  });

  it("the rows are invisible to any query that didn't open the case table", async () => {
    const n = await withTenant(await getOrm(), w.owner, async (em) => {
      const raw = await em.execute("SELECT count(*)::int AS n FROM safeguarding_cases");
      const orm = await em.count(CaseRow, {});
      return { raw: raw[0]!.n as number, orm };
    });
    expect(n).toEqual({ raw: 0, orm: 0 });
  });

  it("the DSL triages, shares with a reader, and closing needs an outcome", async () => {
    const dsl = { authData: w.dsl };
    const d = await safety.safeguardingCase({ id: caseId }, dsl);
    expect(d.allowedTransitions).toEqual(["triage", "referred"]);
    const t = await safety.updateSafeguardingCase(
      {
        idempotencyKey: idem(),
        caseId,
        status: "triage",
        note: "Spoke to the coach",
        addReader: w.owner.userID,
      },
      dsl,
    );
    expect(t.status).toBe("triage");
    expect(t.readers.map((r) => r.userId)).toContain(w.owner.userID);
    // Added by the DSL, the owner may now read that one case.
    expect((await safety.safeguardingCase({ id: caseId }, { authData: w.owner })).reference).toBe(
      d.reference,
    );
    expect(
      await code(
        safety.updateSafeguardingCase(
          { idempotencyKey: idem(), caseId, status: "closed", note: "ok" },
          dsl,
        ),
      ),
    ).toBe("failed_precondition");
    // The guardian's access log never shows a safeguarding read.
    const log = await safety.accessLog({ athleteId: adam }, { authData: w.guardian });
    expect(log.entries.some((e) => e.resource === "safeguarding_case")).toBe(false);
  });
});

describe("credentials, ratio and the session", () => {
  it("below ratio can't start; verified staff unblock it; the cron blocks a lapsed coach", async () => {
    const o = { authData: w.owner };
    const eventId = await soonSession(w, 15, { coachStaffIds: [w.staff.head] });
    const v = await safety.sessionSafety({ eventId }, { authData: w.headCoach });
    expect(v.staff[0]).toMatchObject({ name: "Omar Head", verified: false });
    expect(v.ratio.blocksStart).toBe(true);
    for (const kind of ["background_check", "licence", "first_aid"])
      await safety.saveCredential(
        {
          idempotencyKey: idem(),
          staffId: w.staff.head,
          kind,
          issuer: "FA",
          referenceLast4: "AB12",
          issuedOn: "2024-01-01",
          expiresOn: inYears(2),
        },
        o,
      );
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [], stage: "arrived" },
      { authData: w.headCoach },
    );
    const running = await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [], stage: "running" },
      { authData: w.headCoach },
    );
    expect(running.started).toBe(true);
    expect(running.ratio.ok).toBe(true);

    // First aid lapses: the cron blocks assignment and the coach can't record stages.
    await withTenant(await getOrm(), w.owner, async (em) => {
      const c = await em.findOneOrFail(CredentialRow, {
        staffId: w.staff.head as never,
        kind: "first_aid",
      });
      c.expiresOn = "2024-06-01";
    });
    const r = await runCredentialsFor(w.tenantId);
    expect(r.blocked).toBeGreaterThanOrEqual(1);
    const s = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOneOrFail(StaffRow, { id: w.staff.head as never }),
    );
    expect(s.assignmentBlocked).toMatch(/first aid expired/);
    // The credentials board shows the block; only safety.manage records credentials.
    const board = await safety.credentialBoard({ authData: w.frontDesk });
    expect(board.rows.find((x) => x.staffId === w.staff.head)?.assignmentBlocked).toMatch(
      /first aid expired/,
    );
    expect(
      await code(
        safety.saveCredential(
          {
            idempotencyKey: idem(),
            staffId: w.staff.head,
            kind: "first_aid",
            issuer: "Red Crescent",
            referenceLast4: "0001",
            issuedOn: "2024-01-01",
            expiresOn: inYears(2),
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        safety.advanceSession(
          { idempotencyKey: idem(), eventId, athleteIds: [], stage: "ended" },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("ratio rules validate and the internal check answers scheduling", async () => {
    expect(
      await code(
        safety.saveRatioRules({ idempotencyKey: idem(), rules: [] }, { authData: w.owner }),
      ),
    ).toBe("invalid_argument");
    const r = await safety.ratioCheck(
      { ageGroup: "U10", staffCount: 1, athleteIds: w.u10.athletes.slice(0, 5) },
      { authData: w.owner },
    );
    expect(r.ok).toBe(true);
    const low = await safety.ratioCheck(
      { ageGroup: "U8", staffCount: 1, athleteIds: [] },
      { authData: w.owner },
    );
    expect(low.ok).toBe(true); // no athletes, nothing to supervise
    expect(
      await code(
        safety.saveRatioRules({ idempotencyKey: idem(), rules: [] }, { authData: w.guardian }),
      ),
    ).toBe("permission_denied");
  });
});

describe("incidents + return to play", () => {
  it("a suspected concussion starts RTP; the guardian signs off once", async () => {
    const inc = await safety.reportIncident(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        eventId: null,
        kind: "injury",
        occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
        location: "Pitch 1",
        bodyPart: "Head",
        description: "Clash of heads in a header challenge, dazed for a minute.",
        firstAidGiven: "Ice pack, monitored",
        suspectedConcussion: true,
        outcome: "Collected by mum",
      },
      { authData: w.headCoach },
    );
    expect(inc.rtp?.status.current).toBe("rest");
    expect(inc.rtp?.status.canAdvance).toBe(false);
    expect(
      await code(
        safety.advanceRtp(
          { idempotencyKey: idem(), incidentId: inc.id },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        safety.signOffIncident(
          { idempotencyKey: idem(), incidentId: inc.id, agreed: true, comment: null },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
    const signed = await safety.signOffIncident(
      { idempotencyKey: idem(), incidentId: inc.id, agreed: true, comment: null },
      { authData: w.guardian },
    );
    expect(signed.status).toBe("signed_off");
    expect(await code(safety.incident({ id: inc.id }, { authData: w.otherGuardian }))).toBe(
      "not_found",
    );
    const fam = await safety.familySafety({ authData: w.guardian });
    expect(fam.children[0]!.incidentsAwaitingSignOff).toBe(0);
    expect(fam.children[0]!.autonomy.level).toBe("guardian_managed");
  });
});

describe("emergency broadcast + roll-call", () => {
  it("reaches guardians of the session; acknowledgements fill the roll-call", async () => {
    const eventId = await soonSession(w, 40);
    const b = await safety.sendEmergencyBroadcast(
      {
        idempotencyKey: idem(),
        kind: "lightning",
        title: "Lightning — pitch closed",
        message: "Lightning nearby. Training is paused; athletes are inside the clubhouse.",
        eventIds: [eventId],
        cancelSessions: false,
      },
      { authData: w.owner },
    );
    // The hand-off runs in a job after the request answers: wait for it, then read the roll-call.
    expect((await settled(w, b.id)).rollCall.total).toBeGreaterThanOrEqual(2);
    const mine = await safety.myEmergencyAlerts({ authData: w.guardian });
    expect(mine.alerts[0]!.athleteNames).toEqual(["Adam"]);
    const audits = vi.spyOn(auditRecorded, "publish");
    await safety.acknowledgeEmergency(
      { idempotencyKey: idem(), broadcastId: b.id, status: "safe" },
      { authData: w.guardian },
    );
    // ACA-2369: the guardian's own answer is audited per child (status words, never the note);
    // the same answer again records nothing new.
    const answered = () =>
      audits.mock.calls
        .map(([m]) => m)
        .filter((m) => m.action === "emergency.acknowledged" && m.target.id === b.id);
    expect(answered()).toHaveLength(1);
    expect(answered()[0]!.target.athleteId).toMatch(/^ath_/);
    expect(answered()[0]!.changes).toEqual([
      { field: "ackStatus", before: null, after: "safe", class: "internal" },
    ]);
    await safety.acknowledgeEmergency(
      { idempotencyKey: idem(), broadcastId: b.id, status: "safe", note: "All fine" },
      { authData: w.guardian },
    );
    expect(answered()).toHaveLength(1);
    audits.mockRestore();
    const after = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
    expect(after.rollCall.acknowledged).toBe(1);
    await safety.closeEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(
      await code(
        safety.acknowledgeEmergency(
          { idempotencyKey: idem(), broadcastId: b.id, status: "need_help" },
          { authData: w.otherGuardian },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

// ACA-2202: the session safety view decides "on duty" the way the medical card does: the coach
// ASSIGNED to the session (whichever team they coach), never merely a coach of the team.
describe("on duty follows the assigned session (ACA-2202)", () => {
  it("a coach of ANOTHER team assigned to the session opens it and is on duty; not assigned, not found", async () => {
    const listed = await dutyCoach(w, "Listed U10 Coach");
    const outside = await dutyCoach(w, "Outside Cover Coach", w.u12);
    const bystander = await dutyCoach(w, "Outside Coach not on it", w.u12);
    const eventId = await soonSession(w, 20, {
      coachStaffIds: [listed.staffId, outside.staffId],
    });
    const v = await safety.sessionSafety({ eventId }, { authData: outside.auth });
    expect(v.medical).toMatchObject({ allowed: true, basis: "on_duty", eventId });
    expect(v.roster.map((r) => r.athleteId)).toContain(adam);
    expect(await code(safety.sessionSafety({ eventId }, { authData: bystander.auth }))).toBe(
      "not_found",
    );
    // The batch read answers the same: the assigned outside coach gets the roster, the other none.
    expect(
      (await safety.sessionRosters({ eventIds: [eventId] }, { authData: outside.auth })).rosters,
    ).toHaveLength(1);
    expect(
      (await safety.sessionRosters({ eventIds: [eventId] }, { authData: bystander.auth })).rosters,
    ).toEqual([]);
  });

  it("a coach of the team who is NOT assigned still opens the session but is not on duty", async () => {
    const listed = await dutyCoach(w, "Listed U10 Coach");
    const teamCoach = await dutyCoach(w, "U10 Coach not on it");
    const eventId = await soonSession(w, 20, { coachStaffIds: [listed.staffId] });
    const v = await safety.sessionSafety({ eventId }, { authData: teamCoach.auth });
    expect(v.medical.allowed).toBe(false);
    const own = await safety.sessionSafety({ eventId }, { authData: listed.auth });
    expect(own.medical).toMatchObject({ allowed: true, basis: "on_duty", eventId });
  });

  it("a coach assigned in ANOTHER academy gets nothing here", async () => {
    const other = await careWorld("safetyotheracad");
    const away = await dutyCoach(other, "Coach of the other academy");
    const listed = await dutyCoach(w, "Listed U10 Coach");
    const eventId = await soonSession(w, 20, { coachStaffIds: [listed.staffId] });
    const theirs = await soonSession(other, 20, { coachStaffIds: [away.staffId] });
    expect(
      (await safety.sessionSafety({ eventId: theirs }, { authData: away.auth })).medical.allowed,
    ).toBe(true);
    expect(await code(safety.sessionSafety({ eventId }, { authData: away.auth }))).toBe(
      "not_found",
    );
  });
});
