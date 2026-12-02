import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  ERROR_CODE_FIELD,
  PAPER_FORM_ATTESTATION_VERSION,
  TRIAL_VIDEO_CONSENT_TEXT_VERSION,
} from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/testing";
import type { SubmitRequest } from "../../crm/actions/registrations.action";
import { trialVideoConsentChanged } from "../../../infra/topics";
import { TrialCandidateRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  buildTestWorld,
  consentFormTemplate,
  draft,
  idem,
  letters,
  paperScan,
  pendingPaperScan,
  type TestWorld,
} from "../../../__tests__/testing";
import {
  ADULT_TRIALIST_DECIDES,
  ADULT_TRIALIST_SIGNS_OWN_FORM,
} from "../actions/trial-video.action";

const first = <T>(xs: readonly T[]): T => {
  const x = xs[0];
  if (x === undefined) throw new Error("expected at least one");
  return x;
};

/*
 * Trial-day video consent (video.trialDay): flag off → every endpoint not_found and nothing
 * recorded; a coach can't record it; the context video-analysis reads is for
 * `registrations.review` at the team only (a coach gets not_found); outcomes and consent validity
 * follow the board. ACA-2584 (CTO ruling, FIG-88): staff can never record the family's yes as
 * theirs: a staff yes is only a signed paper form on file (scan, the academy's form version, the
 * attestation), stored as `paper_form`; a refusal heard by staff is still recorded.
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
        // One session holds every trialist this file invites (16 today: 2 here, 4 `fresh`, 10
        // `aged`), so the session-full rule (non-cancelled invites < capacity) never trips a test
        // that isn't about it. 40 is the most a session can hold.
        capacity: 40,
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

  let form = { id: "", version: 1 };
  const record = async (
    who: AuthData,
    candidateId: string,
    granted: boolean,
    givenBy: string,
    opts: { paper?: boolean; attestationVersion?: string; formVersion?: number } = {},
  ) =>
    people.recordTrialVideoConsent(
      {
        idempotencyKey: idem(),
        candidateId,
        granted,
        givenBy,
        textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
        ...(opts.paper
          ? {
              paperForm: {
                fileId: await paperScan(A.tenantId, who),
                formTemplateId: form.id,
                formVersion: opts.formVersion ?? form.version,
              },
              attest: true,
              attestationVersion: opts.attestationVersion ?? PAPER_FORM_ATTESTATION_VERSION,
            }
          : {}),
      },
      { authData: who },
    );

  it("flag off: recording and the context are not_found, and nothing is recorded", async () => {
    form = await consentFormTemplate(A.owner);
    await setFlag(A.tenantId, false);
    expect(await code(record(A.frontDesk, child, true, "guardian", { paper: true }))).toBe(
      "not_found",
    );
    expect(await code(people.trialVideoContext({ slotId }, { authData: A.frontDesk }))).toBe(
      "not_found",
    );
    const board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === child)?.videoConsent ?? null).toBeNull();
  });

  it("a staff yes is only a paper form on file, never the family's consent (ACA-2584)", async () => {
    await setFlag(A.tenantId, true);
    // ACA-2584 (CTO ruling): this test used to have the desk record the guardian's (and the adult
    // trialist's) yes; staff can't any more, so a yes without the signed form is refused.
    expect(await code(record(A.frontDesk, child, true, "guardian"))).toBe("invalid_argument");
    expect(await code(record(A.frontDesk, adult, true, "trialist"))).toBe("invalid_argument");
    const c = await record(A.frontDesk, child, true, "guardian", { paper: true });
    expect(c.videoConsent).toMatchObject({
      granted: true,
      givenBy: "paper_form",
      valid: true,
      paperForm: {
        hasFile: true,
        formTemplateId: form.id,
        formVersion: form.version,
        legacy: false,
      },
    });
    const ad = await record(A.frontDesk, adult, true, "trialist", { paper: true });
    expect(ad.videoConsent).toMatchObject({ granted: true, givenBy: "paper_form", valid: true });
  });

  it("a paper form needs the current attestation and the academy's form version", async () => {
    await setFlag(A.tenantId, true);
    const kid = await fresh();
    expect(
      await code(
        record(A.frontDesk, kid, true, "guardian", { paper: true, attestationVersion: "x" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(record(A.frontDesk, kid, true, "guardian", { paper: true, formVersion: 99 })),
    ).toBe("invalid_argument");
    let board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === kid)?.videoConsent ?? null).toBeNull();
    // A refusal heard by staff is still recorded, with no form and no text.
    const no = await record(A.frontDesk, kid, false, "guardian");
    expect(no.videoConsent).toMatchObject({ granted: false, valid: false });
    // The giver of a refusal is named as before.
    expect(await code(record(A.frontDesk, kid, false, "coach"))).toBe("invalid_argument");
    board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === kid)?.videoConsent?.valid).toBe(false);
  });

  it("the family's own answer: only the request's guardian account, never staff or a stranger", async () => {
    await setFlag(A.tenantId, true);
    const mine = (who: AuthData) =>
      people.setMyTrialVideoConsent(
        {
          idempotencyKey: idem(),
          candidateId: child,
          granted: true,
          textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
        },
        { authData: who },
      );
    // A trial booked by the desk has no family account behind it: the paper form stays as it is.
    expect(await code(mine(A.frontDesk))).toBe("not_found");
    expect(await code(mine(A.guardianAuth(newPublicId("user"))))).toBe("not_found");
    const board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === child)?.videoConsent?.givenBy).toBe("paper_form");
  });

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

  /** Store a birth date on a trialist as it is (a corrupted row: "not-a-date" reads as no age). */
  const setBirthDate = async (candidateId: string, dateOfBirth: string) =>
    withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const c = await em.findOneOrFail(
        TrialCandidateRow,
        { id: candidateId as never },
        { filters: { scope: false } },
      );
      c.child = { ...c.child, dateOfBirth };
      await em.flush();
    });

  it("an unreadable birth date fails closed: no desk yes is taken, a refusal still is (R6, main hotfix #4)", async () => {
    await setFlag(A.tenantId, true);
    const kid = await fresh();
    // A paper form put on file while the birth date still read.
    await record(A.frontDesk, kid, true, "guardian", { paper: true });
    await setBirthDate(kid, "not-a-date");
    try {
      // The form on file is asked again (blurred, kept): never valid, never deleted for it.
      const board = await people.trialBoard({ authData: A.frontDesk });
      expect(board.candidates.find((c) => c.id === kid)?.videoConsent).toMatchObject({
        givenBy: "paper_form",
        valid: false,
      });
      // A new paper yes, credited to the guardian or to the trialist, is refused.
      expect(await code(record(A.frontDesk, kid, true, "guardian", { paper: true }))).toBe(
        "invalid_argument",
      );
      expect(await code(record(A.frontDesk, kid, true, "trialist", { paper: true }))).toBe(
        "invalid_argument",
      );
      // A refusal is still recorded (it only protects the trialist).
      const no = await record(A.frontDesk, kid, false, "guardian");
      expect(no.videoConsent).toMatchObject({ granted: false, valid: false });
    } finally {
      // Put a readable date back (the board reads every trialist).
      await setBirthDate(kid, dob(10));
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

  it("the request's guardian sees the paper form, opens its scan, confirms it and withdraws it (ACA-2584)", async () => {
    await setFlag(A.tenantId, true);
    const kid = await fresh();
    await record(A.frontDesk, kid, true, "guardian", { paper: true });
    // A family account behind the trial: the guardian's own request, linked to the trialist as a
    // converted trial would be (fixture: the conversion itself needs a session that took place).
    const fam = await people.createAthlete(draft(A.teams.u10.id), { authData: A.frontDesk });
    const huda = first(fam.guardians).userId;
    await A.claim(huda);
    const asHuda = A.guardianAuth(huda, "Huda Trial");
    const request: SubmitRequest = {
      idempotencyKey: idem(),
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
      sportKey: "football",
      preferredTeamId: A.teams.u10.id,
      marketingConsent: false,
      acceptTerms: true,
    };
    const reg = await people.submitRegistration(request, { authData: asHuda });
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute("UPDATE trial_candidates SET registration_id = ? WHERE id = ?", [
        fromPublicId("registration", reg.id),
        fromPublicId("trialCandidate", kid),
      ]),
    );

    // The guardian sees "Paper form on file" with the text to confirm against; a stranger sees none.
    const mine = await people.myTrialVideoConsents({ authData: asHuda });
    expect(mine.textVersion).toBe(TRIAL_VIDEO_CONSENT_TEXT_VERSION);
    expect(mine.items.find((i) => i.candidateId === kid)).toMatchObject({
      childFirstName: "Lina",
      consent: { granted: true, givenBy: "paper_form", valid: true, paperForm: { hasFile: true } },
    });
    const stranger = A.guardianAuth(newPublicId("user"));
    expect((await people.myTrialVideoConsents({ authData: stranger })).items).toEqual([]);

    // The scan: the guardian and the desk get a short link; a stranger and a coach don't.
    const scan = (who: AuthData) =>
      people.trialVideoPaperFormFileUrl({ candidateId: kid }, { authData: who });
    expect((await scan(asHuda)).url).toMatch(/^https?:\/\//);
    expect((await scan(A.frontDesk)).url).toMatch(/^https?:\/\//);
    expect(await code(scan(stranger))).toBe("not_found");
    expect(await code(scan(A.coach))).toBe("not_found");

    // Confirm: it becomes the guardian's own decision, against the current text.
    const yes = await people.setMyTrialVideoConsent(
      {
        idempotencyKey: idem(),
        candidateId: kid,
        granted: true,
        textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
      },
      { authData: asHuda },
    );
    expect(yes).toMatchObject({ granted: true, givenBy: "guardian", valid: true });
    expect(yes.paperForm ?? null).toBeNull();
    // The guardian answered in the app: staff can't put a paper form over it (as safety refuses).
    expect(await code(record(A.frontDesk, kid, true, "guardian", { paper: true }))).toBe(
      "failed_precondition",
    );
    // The confirmed record has no paper form any more, so there is no scan to open.
    expect(await code(scan(asHuda))).toBe("not_found");

    // Withdraw: effective at once.
    const no = await people.setMyTrialVideoConsent(
      { idempotencyKey: idem(), candidateId: kid, granted: false },
      { authData: asHuda },
    );
    expect(no).toMatchObject({ granted: false, givenBy: "guardian", valid: false, pending: false });
    // D3: a desk refusal over the guardian's own no changes nothing: still their decision.
    const desk = await record(A.frontDesk, kid, false, "guardian");
    expect(desk.videoConsent).toMatchObject({
      granted: false,
      givenBy: "guardian",
      valid: false,
      recordedAt: no.recordedAt,
    });
    // R1/R2: a paper form after it is stored as received, waiting for the guardian: never a yes.
    const late = await record(A.frontDesk, kid, true, "guardian", { paper: true });
    expect(late.videoConsent).toMatchObject({
      granted: true,
      givenBy: "paper_form",
      valid: false,
      pending: true,
    });
    const board = await people.trialBoard({ authData: A.frontDesk });
    expect(board.candidates.find((c) => c.id === kid)?.videoConsent).toMatchObject({
      valid: false,
      pending: true,
    });
    // The guardian sees it waiting, and confirms it in the app: their own yes.
    const waiting = await people.myTrialVideoConsents({ authData: asHuda });
    expect(waiting.items.find((i) => i.candidateId === kid)?.consent).toMatchObject({
      pending: true,
      valid: false,
    });
    const confirmed = await people.setMyTrialVideoConsent(
      {
        idempotencyKey: idem(),
        candidateId: kid,
        granted: true,
        textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
      },
      { authData: asHuda },
    );
    expect(confirmed).toMatchObject({
      granted: true,
      givenBy: "guardian",
      valid: true,
      pending: false,
    });
  });

  it("a refusal the desk heard is not the guardian answering in the app: paper may follow it", async () => {
    await setFlag(A.tenantId, true);
    const kid = await fresh();
    await record(A.frontDesk, kid, false, "guardian");
    const yes = await record(A.frontDesk, kid, true, "guardian", { paper: true });
    expect(yes.videoConsent).toMatchObject({ granted: true, givenBy: "paper_form" });
  });

  it("the scan is bound only after the record and its audit: a failed bind leaves the upload for the retry", async () => {
    await setFlag(A.tenantId, true);
    const kid = await fresh();
    // The scan isn't finished: the paper form is recorded and audited, binding it fails.
    const scan = await pendingPaperScan(A.tenantId, A.frontDesk);
    const body = {
      idempotencyKey: idem(),
      candidateId: kid,
      granted: true,
      givenBy: "guardian",
      paperForm: { fileId: scan.fileId, formTemplateId: form.id, formVersion: form.version },
      attest: true,
      attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
    };
    expect(await code(people.recordTrialVideoConsent(body, { authData: A.frontDesk }))).toBe(
      "failed_precondition",
    );
    // The same upload is not burned: once finished, the retry binds it to the same record.
    await scan.finish();
    const out = await people.recordTrialVideoConsent(body, { authData: A.frontDesk });
    expect(out.videoConsent).toMatchObject({
      granted: true,
      givenBy: "paper_form",
      paperForm: { hasFile: true, formVersion: form.version },
    });
    const url = await people.trialVideoPaperFormFileUrl(
      { candidateId: kid },
      { authData: A.frontDesk },
    );
    expect(url.url).toMatch(/^https?:\/\//);
  });

  /*
   * R6 (ACA-2584, CTO ruling FIG-88, 28 Nov): from 18 the trialist decides their own trial video
   * consent. A guardian's yes AND no (in the family app, or credited to the guardian at the desk)
   * are refused (R8: with the trial's own code, not safety's Consent Centre one) before anything is
   * written or published, so a refused call never purges the adult's clips. The trialist's own
   * refusal still goes through (and purges). R8 (D1): the adult's own answer at the desk takes
   * effect over whatever the guardian answered while they were a child.
   */
  describe("R6: an adult trialist decides their own trial video consent", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const aged = async (age: number) =>
      (
        await people.inviteTrialCandidate(
          {
            idempotencyKey: idem(),
            slotId,
            child: {
              firstName: "Sami",
              lastName: `Trial${letters()}`,
              dateOfBirth: dob(age),
              gender: "male",
            },
            guardian: {
              firstName: "Rania",
              lastName: "Trial",
              email: `rania.${letters()}@example.com`,
              phone: null,
            },
          },
          { authData: A.frontDesk },
        )
      ).id;

    /** A guardian account's own trial request behind these trialists (as the paper-form test does). */
    const requestedBy = async (candidateIds: readonly string[]) => {
      const fam = await people.createAthlete(draft(A.teams.u10.id), { authData: A.frontDesk });
      const userId = first(fam.guardians).userId;
      await A.claim(userId);
      const asGuardian = A.guardianAuth(userId, "Rania Trial");
      const reg = await people.submitRegistration(
        {
          idempotencyKey: idem(),
          child: {
            firstName: "Sami",
            lastName: `Trial${letters()}`,
            dateOfBirth: dob(10),
            gender: "male",
          },
          guardian: {
            firstName: "Rania",
            lastName: "Trial",
            email: `rania.${letters()}@example.com`,
            phone: null,
          },
          sportKey: "football",
          preferredTeamId: A.teams.u10.id,
          marketingConsent: false,
          acceptTerms: true,
        },
        { authData: asGuardian },
      );
      for (const id of candidateIds)
        await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
          em.execute("UPDATE trial_candidates SET registration_id = ? WHERE id = ?", [
            fromPublicId("registration", reg.id),
            fromPublicId("trialCandidate", id),
          ]),
        );
      return asGuardian;
    };

    const adultRefusal = {
      code: "failed_precondition",
      message: ADULT_TRIALIST_DECIDES,
      details: {
        fields: expect.arrayContaining([
          { field: ERROR_CODE_FIELD, message: "people_trial_video_adult_trialist_decides" },
        ]),
      },
    };

    /** The refusals published for one trialist (video-analysis deletes their clips on each). */
    const purgesOf = (publish: { mock: { calls: { candidateId: string }[][] } }, id: string) =>
      publish.mock.calls.filter((call) => call.some((m) => m.candidateId === id)).length;

    const standing = async (id: string) =>
      (await people.trialBoard({ authData: A.frontDesk })).candidates.find((c) => c.id === id)
        ?.videoConsent ?? null;

    it("an unreadable birth date: the guardian's yes in the family app is refused, their no still recorded (main hotfix #4)", async () => {
      await setFlag(A.tenantId, true);
      const kid = await aged(10);
      const asGuardian = await requestedBy([kid]);
      const mine = (granted: boolean) =>
        people.setMyTrialVideoConsent(
          {
            idempotencyKey: idem(),
            candidateId: kid,
            granted,
            ...(granted ? { textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION } : {}),
          },
          { authData: asGuardian },
        );
      await setBirthDate(kid, "not-a-date");
      try {
        expect(await code(mine(true))).toBe("invalid_argument");
        expect(await standing(kid)).toBeNull();
        expect(await mine(false)).toMatchObject({ granted: false, givenBy: "guardian" });
      } finally {
        await setBirthDate(kid, dob(10));
      }
    });

    it("the guardian's yes and no in the family app are refused from 18; nothing is written or purged", async () => {
      await setFlag(A.tenantId, true);
      const grown = await aged(19);
      const kid = await aged(10);
      // The adult trialist's own signed form is on file.
      await record(A.frontDesk, grown, true, "trialist", { paper: true });
      const asGuardian = await requestedBy([grown, kid]);
      const publish = vi.spyOn(trialVideoConsentChanged, "publish");
      const mine = (candidateId: string, granted: boolean) =>
        people.setMyTrialVideoConsent(
          {
            idempotencyKey: idem(),
            candidateId,
            granted,
            ...(granted ? { textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION } : {}),
          },
          { authData: asGuardian },
        );

      // The guardian's NEW no (it used to go through and purge the adult's clips) and yes.
      await expect(mine(grown, false)).rejects.toMatchObject(adultRefusal);
      await expect(mine(grown, true)).rejects.toMatchObject(adultRefusal);
      expect(purgesOf(publish, grown)).toBe(0);
      expect(await standing(grown)).toMatchObject({
        granted: true,
        givenBy: "paper_form",
        valid: true,
      });

      // The app follows the server: the guardian reads the adult's consent but can't answer it.
      const list = await people.myTrialVideoConsents({ authData: asGuardian });
      expect(list.items.find((i) => i.candidateId === grown)).toMatchObject({
        canDecide: false,
        consent: { givenBy: "paper_form", valid: true },
      });
      expect(list.items.find((i) => i.candidateId === kid)?.canDecide).toBe(true);

      // A child's consent is still the guardian's to give and to withdraw.
      expect(await mine(kid, true)).toMatchObject({ granted: true, givenBy: "guardian" });
      expect(await mine(kid, false)).toMatchObject({ granted: false, givenBy: "guardian" });
      expect(purgesOf(publish, kid)).toBe(1);
    });

    it("the desk can't credit a refusal (or a paper form) to the guardian from 18; the trialist's own refusal stands", async () => {
      await setFlag(A.tenantId, true);
      const grown = await aged(19);
      await record(A.frontDesk, grown, true, "trialist", { paper: true });
      const publish = vi.spyOn(trialVideoConsentChanged, "publish");

      // A refusal credited to the guardian (it used to be stored and purge the adult's clips).
      await expect(record(A.frontDesk, grown, false, "guardian")).rejects.toMatchObject(
        adultRefusal,
      );
      // A paper form said to be the guardian's is the guardian's decision too.
      await expect(
        record(A.frontDesk, grown, true, "guardian", { paper: true }),
      ).rejects.toMatchObject(adultRefusal);
      expect(purgesOf(publish, grown)).toBe(0);
      expect(await standing(grown)).toMatchObject({
        granted: true,
        givenBy: "paper_form",
        valid: true,
      });

      // The trialist's own refusal, heard at the desk, is theirs: recorded, and the clips go.
      const no = await record(A.frontDesk, grown, false, "trialist");
      expect(no.videoConsent).toMatchObject({ granted: false, givenBy: "trialist", valid: false });
      expect(purgesOf(publish, grown)).toBe(1);

      // Under 18 the desk still records the guardian's refusal it heard.
      const kid = await aged(10);
      const kidNo = await record(A.frontDesk, kid, false, "guardian");
      expect(kidNo.videoConsent).toMatchObject({ granted: false, givenBy: "guardian" });
      expect(purgesOf(publish, kid)).toBe(1);
    });

    /** What the guardian answered in the family app while the trialist was a child (fixture). */
    const childhoodAnswer = async (
      candidateId: string,
      guardianUserId: string,
      granted: boolean,
    ) => {
      const at = new Date(Date.now() - 400 * 24 * HOUR).toISOString();
      await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute("UPDATE trial_candidates SET video_consent = ?::jsonb WHERE id = ?", [
          JSON.stringify({
            granted,
            givenBy: "guardian",
            recordedByUserId: guardianUserId,
            recordedAt: at,
            textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
            ...(granted ? {} : { guardianRefusal: { userId: guardianUserId, at } }),
          }),
          fromPublicId("trialCandidate", candidateId),
        ]),
      );
    };

    const retention = () => authAs({ tenantID: A.tenantId, name: "Trial video retention" });
    const outcomeOf = async (id: string) =>
      (
        await people.trialVideoOutcomes({ candidateIds: [id] }, { authData: retention() })
      ).outcomes.find((o) => o.candidateId === id);

    it("R8 (D1a): over the guardian's no from their childhood, the adult's own signed form is valid and nothing is purged", async () => {
      await setFlag(A.tenantId, true);
      const grown = await aged(19);
      const asGuardian = await requestedBy([grown]);
      await childhoodAnswer(grown, asGuardian.userID, false);
      expect(await outcomeOf(grown)).toMatchObject({
        consentState: "refused",
        consentValid: false,
      });
      const publish = vi.spyOn(trialVideoConsentChanged, "publish");

      // The trialist's own signed form: their decision, not "received, waiting for the guardian".
      const own = await record(A.frontDesk, grown, true, "trialist", { paper: true });
      expect(own.videoConsent).toMatchObject({
        granted: true,
        givenBy: "paper_form",
        valid: true,
        pending: false,
      });
      // The guardian's childhood no is not carried over onto it.
      const row = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ refusal: unknown; signed_by: string | null }[]>(
          "SELECT video_consent->'guardianRefusal' AS refusal, video_consent->'paperForm'->>'signedBy' AS signed_by FROM trial_candidates WHERE id = ?",
          [fromPublicId("trialCandidate", grown)],
        ),
      );
      expect(first(row)).toMatchObject({ refusal: null, signed_by: "trialist" });
      // The purge reads it as valid: the adult's yes on file deletes nothing.
      expect(await outcomeOf(grown)).toMatchObject({ consentState: "valid", consentValid: true });
      expect(purgesOf(publish, grown)).toBe(0);
      // The guardian reads it as the adult's, valid, and can't answer it.
      const list = await people.myTrialVideoConsents({ authData: asGuardian });
      expect(list.items.find((i) => i.candidateId === grown)).toMatchObject({
        canDecide: false,
        consent: { givenBy: "paper_form", valid: true, pending: false },
      });
    });

    it("R8 (D1a): over the guardian's no from their childhood, the adult's own desk refusal is recorded as theirs", async () => {
      await setFlag(A.tenantId, true);
      const grown = await aged(19);
      const asGuardian = await requestedBy([grown]);
      await childhoodAnswer(grown, asGuardian.userID, false);
      const before = await standing(grown);
      const publish = vi.spyOn(trialVideoConsentChanged, "publish");

      // Not "resumed" as the guardian's no: the trialist's own refusal is the record now.
      const no = await record(A.frontDesk, grown, false, "trialist");
      expect(no.videoConsent).toMatchObject({ granted: false, givenBy: "trialist", valid: false });
      expect(no.videoConsent?.recordedAt).not.toBe(before?.recordedAt);
      expect(purgesOf(publish, grown)).toBe(1);
      expect(await outcomeOf(grown)).toMatchObject({ consentState: "refused" });
    });

    it("R8 (D1b): the guardian's yes from their childhood is asked again at 18; the adult's own signed form is theirs, not refused as the guardian's", async () => {
      await setFlag(A.tenantId, true);
      const grown = await aged(19);
      const asGuardian = await requestedBy([grown]);
      await childhoodAnswer(grown, asGuardian.userID, true);
      // ACA-2125: asked again (blur, keep), never a refusal, so nothing is deleted on it.
      expect(await outcomeOf(grown)).toMatchObject({
        consentState: "ask_again",
        consentValid: false,
      });
      const publish = vi.spyOn(trialVideoConsentChanged, "publish");

      // Not people_trial_video_decided_by_guardian: from 18 the guardian's answer doesn't block it.
      const own = await record(A.frontDesk, grown, true, "trialist", { paper: true });
      expect(own.videoConsent).toMatchObject({ granted: true, givenBy: "paper_form", valid: true });
      expect(await outcomeOf(grown)).toMatchObject({ consentState: "valid", consentValid: true });
      expect(purgesOf(publish, grown)).toBe(0);

      // Under 18 the guardian's own yes in the app still blocks paper over it.
      const kid = await aged(10);
      const asKidGuardian = await requestedBy([kid]);
      await childhoodAnswer(kid, asKidGuardian.userID, true);
      await expect(
        record(A.frontDesk, kid, true, "guardian", { paper: true }),
      ).rejects.toMatchObject({
        code: "failed_precondition",
        details: {
          fields: expect.arrayContaining([
            { field: ERROR_CODE_FIELD, message: "people_trial_video_decided_by_guardian" },
          ]),
        },
      });
    });

    it("R8 (nit 1): from 18 a paper yes must be credited to the trialist; anything else is refused and nothing is written", async () => {
      await setFlag(A.tenantId, true);
      const grown = await aged(19);
      const publish = vi.spyOn(trialVideoConsentChanged, "publish");
      for (const givenBy of ["", "paper_form", "coach", "Trialist"])
        await expect(
          record(A.frontDesk, grown, true, givenBy, { paper: true }),
          givenBy,
        ).rejects.toMatchObject({
          code: "invalid_argument",
          message: ADULT_TRIALIST_SIGNS_OWN_FORM,
          details: {
            fields: expect.arrayContaining([
              { field: ERROR_CODE_FIELD, message: "people_trial_video_adult_signs_own_form" },
            ]),
          },
        });
      expect(await standing(grown)).toBeNull();
      expect(purgesOf(publish, grown)).toBe(0);
      // Under 18 a paper yes is the guardian's form, whatever the field says.
      const kid = await aged(10);
      const kidYes = await record(A.frontDesk, kid, true, "", { paper: true });
      expect(kidYes.videoConsent).toMatchObject({
        granted: true,
        givenBy: "paper_form",
        valid: true,
      });
    });
  });
});
