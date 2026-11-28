import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  PAPER_FORM_ATTESTATION_VERSION,
  TRIAL_VIDEO_CONSENT_TEXT_VERSION,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { config, people } from "~encore/clients";

import type { AuthData } from "../../../lib/auth-data";
import { authAs } from "../../../lib/testing";
import type { SubmitRequest } from "../crm/registrations";
import { getOrm } from "../orm";
import {
  buildTestWorld,
  consentFormTemplate,
  draft,
  idem,
  letters,
  paperScan,
  pendingPaperScan,
  type TestWorld,
} from "../testing";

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
});
