import { newPublicId, withTenant } from "@academorix/db";
import { TRIAL_VIDEO_CONSENT_TEXT_VERSION } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { config, people } from "~encore/clients";

import type { AuthData } from "../../../lib/auth-data";
import { authAs } from "../../../lib/testing";
import { TrialCandidateRow } from "../entities";
import { getOrm } from "../orm";
import { buildTestWorld, idem, letters, type TestWorld } from "../testing";

/*
 * Trial-day video consent (video.trialDay): flag off → every endpoint not_found and nothing
 * recorded; the giver must fit the trialist's age (guardian for a child, the trialist from 18); a
 * coach can't record it; the context video-analysis reads is for `registrations.review` at the
 * team only (a coach gets not_found); outcomes and consent validity follow the board. Granting
 * names the consent text the staff showed (consent text B10); a missing or stale text is refused.
 */

const HOUR = 3_600_000;

const operator = (): AuthData => ({
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
});

async function setFlag(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "video.trialDay",
      value,
      reason: "test",
    },
    { authData: operator() },
  );
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? "error";
  }
}

const dob = (age: number) => `${new Date().getUTCFullYear() - age}-01-15`;

describe("trial-day video consent (video.trialDay)", () => {
  let A: TestWorld;
  let slotId = "";
  let child = "";
  let adult = "";

  beforeAll(async () => {
    A = await buildTestWorld("tv");
    const s = await people.createTrialSlot(
      {
        idempotencyKey: idem(),
        teamId: A.teams.u10.id,
        startsAt: new Date(Date.now() + 2 * 24 * HOUR).toISOString(),
        durationMinutes: 60,
        capacity: 4,
      },
      { authData: A.frontDesk },
    );
    slotId = s.id;
    const invite = async (age: number) =>
      (
        await people.inviteTrialCandidate(
          {
            idempotencyKey: idem(),
            slotId,
            child: {
              firstName: "Omar",
              lastName: `Trial${letters()}`,
              dateOfBirth: dob(age),
              gender: "male",
            },
            guardian: {
              firstName: "Mona",
              lastName: "Trial",
              email: `mona.${letters()}@example.com`,
              phone: null,
            },
          },
          { authData: A.frontDesk },
        )
      ).id;
    child = await invite(9);
    adult = await invite(19);
  });

  const record = (
    who: AuthData,
    candidateId: string,
    granted: boolean,
    givenBy: string,
    // null: the request names no text version at all.
    textVersion: string | null = TRIAL_VIDEO_CONSENT_TEXT_VERSION,
  ) =>
    people.recordTrialVideoConsent(
      {
        idempotencyKey: idem(),
        candidateId,
        granted,
        givenBy,
        textVersion: textVersion ?? undefined,
      },
      { authData: who },
    );

  it("flag off: recording and the context are not_found, and nothing is recorded", async () => {
    await setFlag(A.tenantId, false);
    expect(await code(record(A.frontDesk, child, true, "guardian"))).toBe("not_found");
    expect(await code(people.trialVideoContext({ slotId }, { authData: A.frontDesk }))).toBe(
      "not_found",
    );
    const board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === child)!.videoConsent ?? null).toBeNull();
  });

  it("the giver fits the age: a child's guardian, an adult trialist themself", async () => {
    await setFlag(A.tenantId, true);
    expect(await code(record(A.frontDesk, child, true, "trialist"))).toBe("invalid_argument");
    expect(await code(record(A.frontDesk, adult, true, "guardian"))).toBe("invalid_argument");
    expect(await code(record(A.frontDesk, child, true, "coach"))).toBe("invalid_argument");
    const c = await record(A.frontDesk, child, true, "guardian");
    expect(c.videoConsent).toMatchObject({ granted: true, givenBy: "guardian", valid: true });
    const ad = await record(A.frontDesk, adult, true, "trialist");
    expect(ad.videoConsent).toMatchObject({ granted: true, givenBy: "trialist", valid: true });
  });

  it("granting names the consent text shown: missing or stale is refused, a refusal never needs it", async () => {
    await setFlag(A.tenantId, true);
    const fresh = async () =>
      (
        await people.inviteTrialCandidate(
          {
            idempotencyKey: idem(),
            slotId,
            child: {
              firstName: "Lina",
              lastName: `Trial${letters()}`,
              dateOfBirth: dob(10),
              gender: "female",
            },
            guardian: {
              firstName: "Huda",
              lastName: "Trial",
              email: `huda.${letters()}@example.com`,
              phone: null,
            },
          },
          { authData: A.frontDesk },
        )
      ).id;
    const kid = await fresh();
    expect(await code(record(A.frontDesk, kid, true, "guardian", null))).toBe(
      "failed_precondition",
    );
    expect(await code(record(A.frontDesk, kid, true, "guardian", "trial-video-v0"))).toBe(
      "failed_precondition",
    );
    let board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === kid)!.videoConsent ?? null).toBeNull();
    // A refusal or withdrawal is never blocked by the text.
    const no = await record(A.frontDesk, kid, false, "guardian", null);
    expect(no.videoConsent).toMatchObject({ granted: false, valid: false });
    const yes = await record(A.frontDesk, kid, true, "guardian");
    expect(yes.videoConsent).toMatchObject({ granted: true, valid: true });
    board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === kid)!.videoConsent?.valid).toBe(true);
  });

  it("an unreadable birth date fails closed: neither giver's yes is recorded (R6, ACA-2584)", async () => {
    await setFlag(A.tenantId, true);
    const id = (
      await people.inviteTrialCandidate(
        {
          idempotencyKey: idem(),
          slotId,
          child: {
            firstName: "Sami",
            lastName: `Trial${letters()}`,
            dateOfBirth: dob(12),
            gender: "male",
          },
          guardian: {
            firstName: "Rana",
            lastName: "Trial",
            email: `rana.${letters()}@example.com`,
            phone: null,
          },
        },
        { authData: A.frontDesk },
      )
    ).id;
    // A stored birth date that no longer reads as a date (the age is NaN).
    const setBirthDate = async (dateOfBirth: string) =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
        const c = await em.findOneOrFail(
          TrialCandidateRow,
          { id: id as never },
          { filters: { scope: false } },
        );
        c.child = { ...c.child, dateOfBirth };
        await em.flush();
        return c.videoConsent ?? null;
      });
    const good = dob(12);
    await setBirthDate("not-a-date");
    try {
      expect(await code(record(A.frontDesk, id, true, "guardian"))).toBe("invalid_argument");
      expect(await code(record(A.frontDesk, id, true, "trialist"))).toBe("invalid_argument");
    } finally {
      // Read what is stored and put the readable date back (the board reads every trialist).
      expect(await setBirthDate(good)).toBeNull();
    }
  });

  it("a coach sees the consent but can't record it", async () => {
    await setFlag(A.tenantId, true);
    expect(await code(record(A.coach, child, false, "guardian"))).toBe("permission_denied");
    const board = await people.trialBoard({ authData: A.coach });
    const c = board.candidates.find((x) => x.id === child)!;
    expect(c.canRecordVideoConsent).toBe(false);
    expect(c.videoConsent?.valid).toBe(true);
  });

  it("the context is for registrations.review at the team only", async () => {
    await setFlag(A.tenantId, true);
    expect(await code(people.trialVideoContext({ slotId }, { authData: A.coach }))).toBe(
      "not_found",
    );
    const ctx = await people.trialVideoContext({ slotId }, { authData: A.frontDesk });
    expect(ctx).toMatchObject({ slotId, teamId: A.teams.u10.id, candidateId: null });
    const kid = ctx.candidates.find((c) => c.id === child)!;
    expect(kid).toMatchObject({ outcome: "open", consentValid: true, closedAt: null, age: 9 });
    const byCandidate = await people.trialVideoContext(
      { candidateId: adult },
      { authData: A.frontDesk },
    );
    expect(byCandidate).toMatchObject({ slotId, candidateId: adult });
  });

  it("a withdrawal makes the consent invalid; outcomes report it with the session time", async () => {
    await setFlag(A.tenantId, true);
    const c = await record(A.frontDesk, child, false, "guardian");
    expect(c.videoConsent).toMatchObject({ granted: false, valid: false });
    const system = authAs({ tenantID: A.tenantId, name: "Trial video retention" });
    const out = await people.trialVideoOutcomes(
      { candidateIds: [child, adult, newPublicId("trialCandidate")] },
      { authData: system },
    );
    const kid = out.outcomes.find((o) => o.candidateId === child)!;
    expect(kid).toMatchObject({ outcome: "open", consentValid: false });
    expect(out.outcomes.find((o) => o.candidateId === adult)!.consentValid).toBe(true);
    expect(out.missing).toHaveLength(1);
  });
});
