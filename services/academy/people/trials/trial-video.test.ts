import { newPublicId } from "@academorix/db";
import {
  PAPER_FORM_ATTESTATION_VERSION,
  TRIAL_VIDEO_CONSENT_TEXT_VERSION,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { config, people } from "~encore/clients";

import type { AuthData } from "../../../lib/auth-data";
import { authAs } from "../../../lib/testing";
import {
  buildTestWorld,
  consentFormTemplate,
  idem,
  letters,
  paperScan,
  type TestWorld,
} from "../testing";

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
});
