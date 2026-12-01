import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `onboarding-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
    async gate(on: boolean) {
      await api.demo!.setDemoShow({ show: "betaGate", on, idempotencyKey: key() });
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const reasonOf = (error: unknown) => (error as { reason?: string }).reason;

/*
 * ONBOARDING domain (design canvas, boards CcSignIn, CcBetaAccess, CcBetaRequest, CcPilotSetup,
 * CcPilotInvite, CcPricing), in the style of contract.test.ts: written against `OversightApi`,
 * run for both sample authorities.
 */

const CALLS = [
  "getBetaAccess",
  "redeemBetaCode",
  "requestBetaAccess",
  "getBetaInvitation",
  "answerBetaInvitation",
  "getSignInHelp",
  "startEmailSignIn",
  "askForAccess",
  "getPilotSetup",
  "savePilotStep",
  "invitePilotAcademies",
  "getPlan",
  "chooseHosting",
  "acceptQuote",
  "requestBriefing",
] as const;
const READS = ["getBetaAccess", "getBetaInvitation", "getSignInHelp", "getPilotSetup", "getPlan"];

const form = {
  name: "Rashid Karim",
  role: "Chairman",
  email: "rashid.karim@authority.example",
  authority: "A sample authority",
  academies: "250",
  interests: ["licences", "register"],
} as const;

describe.each(AUTHORITIES)("onboarding (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    for (const call of CALLS) expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("onboarding");
    for (const call of CALLS.filter((c) => READS.includes(c)))
      expect(OVERSIGHT_WRITES).not.toContain(call);
    for (const call of CALLS.filter((c) => !READS.includes(c)))
      expect(OVERSIGHT_WRITES).toContain(call);
  });

  describe("the beta gate", () => {
    it("is off until the demo switches it on, and then asks for the code", async () => {
      const { api, gate } = make(authorityId);
      expect((await api.getBetaAccess()).gate).toBe("off");
      await gate(true);
      const access = await api.getBetaAccess();
      expect(access.gate).toBe("locked");
      expect(access.officials).toHaveLength(4);
      expect(access.demo.codeMask).toContain("•");
      const refused = await failure(() =>
        api.startSignIn({ method: "directory", idempotencyKey: key() }),
      );
      expect(isApiError(refused, "permission_denied")).toBe(true);
      expect(reasonOf(refused)).toBe("beta_code_required");
    });

    it("refuses a wrong code and opens the demo with the sample one", async () => {
      const { api, gate } = make(authorityId);
      await gate(true);
      const officialId = (await api.getBetaAccess()).officials[0]!.id;
      const wrong = await failure(() =>
        api.redeemBetaCode({ code: "NOT-A-CODE", officialId, idempotencyKey: key() }),
      );
      expect(isApiError(wrong, "permission_denied")).toBe(true);
      expect(reasonOf(wrong)).toBe("code_invalid");
      await expect(api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
      // The board shows the code with its middle hidden: that form is accepted too.
      const { codeMask } = (await api.getBetaAccess()).demo;
      await api.redeemBetaCode({ code: codeMask, officialId, idempotencyKey: key() });
      expect((await api.getBetaAccess()).gate).toBe("open");
      expect((await api.getSession()).official.id).toBe(officialId);
    });

    it("only opens the demo as one of the officials it lists", async () => {
      const { api, gate } = make(authorityId);
      await gate(true);
      const { codeMask } = (await api.getBetaAccess()).demo;
      const error = await failure(() =>
        api.redeemBetaCode({ code: codeMask, officialId: "ofc_nobody", idempotencyKey: key() }),
      );
      expect(isApiError(error, "invalid_argument")).toBe(true);
    });

    it("is switched off again by the reset", async () => {
      const { api, gate } = make(authorityId);
      await gate(true);
      await api.demo!.resetDemoData({ idempotencyKey: key() });
      expect((await api.getBetaAccess()).gate).toBe("off");
    });
  });

  describe("the request form", () => {
    it("checks every field and says which one is wrong", async () => {
      const { api } = make(authorityId);
      const error = await failure(() =>
        api.requestBetaAccess({
          name: "",
          role: "",
          email: "not an address",
          authority: "",
          academies: "7" as never,
          interests: [],
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(error, "invalid_argument")).toBe(true);
      const fields = (error as { details: { field: string }[] }).details.map((d) => d.field);
      expect(fields).toEqual(["name", "role", "email", "authority", "academies"]);
    });

    it("ends in a reference, and says nothing was sent", async () => {
      const { api } = make(authorityId);
      const first = await api.requestBetaAccess({ ...form, idempotencyKey: key() });
      expect(first.reference).toBe("OA-2026-0019");
      expect(first.firstName).toBe("Rashid");
      expect(first.sent).toBe(false);
      const second = await api.requestBetaAccess({ ...form, idempotencyKey: key() });
      expect(second.reference).toBe("OA-2026-0020");
    });
  });

  describe("the invitation", () => {
    it("is pending, then accepted once: accepting signs the invited official in", async () => {
      const { api } = make(authorityId);
      const before = await api.getBetaInvitation();
      expect(before.status).toBe("pending");
      expect(before.invitedBy.role).toBe("chairman");
      expect(before.to.role).toBe("head_of_licensing");
      const after = await api.answerBetaInvitation({ accept: true, idempotencyKey: key() });
      expect(after.status).toBe("accepted");
      expect((await api.getSession()).official.role).toBe("head_of_licensing");
      const again = await failure(() =>
        api.answerBetaInvitation({ accept: false, idempotencyKey: key() }),
      );
      expect(reasonOf(again)).toBe("already_answered");
    });

    it("can be declined, and then signs nobody in", async () => {
      const { api } = make(authorityId);
      const after = await api.answerBetaInvitation({ accept: false, idempotencyKey: key() });
      expect(after.status).toBe("declined");
      await expect(api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
    });
  });

  describe("signing in with an address", () => {
    it("signs in the official the address is made from", async () => {
      const { api } = make(authorityId);
      const help = await api.getSignInHelp();
      const domain = help.domains[0]!;
      const result = await api.startEmailSignIn({
        email: `Huda.Nasser@${domain}`,
        method: "directory",
        idempotencyKey: key(),
      });
      // The second authority's sample head of licensing has another name: either way one signs in
      // or the account has no role, never an error.
      expect(["signed_in", "no_role"]).toContain(result.outcome);
    });

    it("tells an account with no Oversight group who to ask, and keeps the ask", async () => {
      const { api } = make(authorityId);
      const access = await api.getSignInHelp();
      const none = authorityId === "auth_nysa" ? "k.darwish" : "k.dahl";
      const email = `${none}@${access.domains[0]}`;
      const result = await api.startEmailSignIn({
        email,
        method: "directory",
        idempotencyKey: key(),
      });
      expect(result).toMatchObject({
        outcome: "no_role",
        account: email,
        administrators: [{ role: "head_of_licensing" }, { role: "chairman" }],
      });
      await api.askForAccess({ email, idempotencyKey: key() });
      await expect(api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
    });

    it("answers an expired directory answer with a reference", async () => {
      const { api } = make(authorityId);
      const help = await api.getSignInHelp();
      const result = await api.startEmailSignIn({
        email: `expired@${help.domains[0]}`,
        method: "directory",
        idempotencyKey: key(),
      });
      expect(result).toEqual({ outcome: "expired", reference: expect.stringMatching(/^SSO-/) });
    });

    it("keeps passkeys for people outside the authority", async () => {
      const { api } = make(authorityId);
      const help = await api.getSignInHelp();
      const own = await failure(() =>
        api.startEmailSignIn({
          email: `someone@${help.domains[0]}`,
          method: "passkey",
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(own)).toBe("use_directory");
      const outside = await failure(() =>
        api.startEmailSignIn({
          email: "reviewer@elsewhere.example",
          method: "passkey",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(outside, "not_found")).toBe(true);
      const directory = await failure(() =>
        api.startEmailSignIn({
          email: "reviewer@elsewhere.example",
          method: "directory",
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(directory)).toBe("not_directory");
    });
  });

  describe("the pilot set-up", () => {
    it("is for the officials with the capability", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector");
      expect(isApiError(await failure(() => api.getPilotSetup()), "permission_denied")).toBe(true);
      await signInAs("head_of_licensing");
      const setup = await api.getPilotSetup();
      expect(setup.can.edit).toBe(true);
    });

    it("shows the four states of a step, as the board draws them", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const setup = await api.getPilotSetup();
      expect(setup.steps.map((s) => s.state)).toEqual([
        "done",
        "current",
        "to_finish",
        "upcoming",
        "upcoming",
        "upcoming",
      ]);
      expect(setup.current).toBe("hosting");
      expect(setup.officials).toMatchObject({ total: 9 });
      expect(setup.hosting.options.find((o) => o.id === "own")!.offered).toBe(false);
      expect(setup.pack.pillars.reduce((n, p) => n + p.weight, 0)).toBe(100);
    });

    it("keeps what is saved as you go, and the step it passed stays to finish", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      await api.savePilotStep({
        step: "hosting",
        done: true,
        next: "officials",
        hosting: "dedicated",
        idempotencyKey: key(),
      });
      await api.savePilotStep({
        step: "officials",
        done: false,
        next: "pack",
        idempotencyKey: key(),
      });
      const setup = await api.getPilotSetup();
      expect(setup.hosting.choice).toBe("dedicated");
      expect(setup.steps.map((s) => s.state)).toEqual([
        "done",
        "done",
        "to_finish",
        "current",
        "upcoming",
        "upcoming",
      ]);
      expect(setup.savedAt).not.toBeNull();
    });

    it("takes pillar weights only when they add up to 100", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const pillars = (await api.getPilotSetup()).pack.pillars;
      const weights = Object.fromEntries(pillars.map((p) => [p.key, p.weight]));
      const bad = await failure(() =>
        api.savePilotStep({
          step: "pack",
          done: false,
          pack: { weights: { ...weights, safeguarding: 30 } },
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(bad)).toBe("weights_sum");
      const moved = { ...weights, safeguarding: 25, facilities: 5 };
      const saved = await api.savePilotStep({
        step: "pack",
        done: false,
        pack: { weights: moved },
        idempotencyKey: key(),
      });
      expect(saved.pack.pillars.find((p) => p.key === "safeguarding")!.weight).toBe(25);
    });

    it("lists the pilot's academies with children as counts only", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const { academies } = await api.getPilotSetup();
      expect(academies.counts).toMatchObject({
        accepted: 3,
        waiting: 2,
        portal: 2,
        importApi: 1,
      });
      expect(academies.invited).toBe(8);
      expect(academies.inPilot).toBe(12);
      for (const row of academies.rows)
        expect(["value", "suppressed"]).toContain(row.athletes?.kind);
      expect(JSON.stringify(academies)).not.toMatch(/ATH-/);
    });

    it("cuts the pilot to the caller's reach", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const whole = (await api.getPilotSetup()).academies.invited;
      const who = await signInAs("chairman");
      expect(who.role).toBe("chairman");
      expect((await api.getPilotSetup()).academies.invited).toBe(whole);
    });

    it("invites academies that are not invited yet and nobody else", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const before = await api.getPilotSetup();
      const pick = before.academies.invitable[0]!;
      const after = await api.invitePilotAcademies({
        academyIds: [pick.id],
        idempotencyKey: key(),
      });
      expect(after.academies.invited).toBe(before.academies.invited + 1);
      expect(after.academies.notInvited).toBe(before.academies.notInvited - 1);
      const unknown = await failure(() =>
        api.invitePilotAcademies({ academyIds: ["aca_nobody"], idempotencyKey: key() }),
      );
      expect(isApiError(unknown, "not_found")).toBe(true);
      const again = await failure(() =>
        api.invitePilotAcademies({ academyIds: [pick.id], idempotencyKey: key() }),
      );
      expect(isApiError(again, "not_found")).toBe(true);
    });

    it("ends when the last step is finished", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const done = await api.savePilotStep({ step: "report", done: true, idempotencyKey: key() });
      expect(done.finished).toBe(true);
      await api.demo!.resetDemoData({ idempotencyKey: key() });
      await signInAs("head_of_licensing");
      expect((await api.getPilotSetup()).finished).toBe(false);
    });

    it("works the report's measures against their targets", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const { report } = await api.getPilotSetup();
      const evidence = report.measures.find((m) => m.key === "evidence_reviewed")!;
      expect(evidence).toMatchObject({ value: 31, of: 34, pct: 91, met: true });
      const questions = report.measures.find((m) => m.key === "questions_answered")!;
      expect(questions).toMatchObject({ value: 14, of: 17, pct: 82, met: false });
      expect(report.recipients).toHaveLength(2);
    });
  });

  describe("the plan and the quote", () => {
    it("is the chairman's", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      expect(isApiError(await failure(() => api.getPlan()), "permission_denied")).toBe(true);
      await signInAs("chairman");
      const plan = await api.getPlan();
      expect(plan.can.accept).toBe(true);
    });

    it("works the quote out in integer minor units in the profile's currency", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("chairman");
      const plan = await api.getPlan();
      const session = await api.getSession();
      expect(plan.currency).toBe(session.profile.fineCurrency);
      expect(plan.academies).toBe(214);
      expect(plan.band).toBe("b250");
      expect(plan.bands.map((b) => b.upTo)).toEqual([250, 1000, 5000, 20000]);
      const q = plan.quote;
      for (const n of [q.annualMinor, q.setupMinor, q.vatMinor, q.firstYearMinor])
        expect(Number.isInteger(n)).toBe(true);
      expect(q.hostingMinor).toBeNull();
      expect(q.vatMinor).toBe(Math.round(((q.annualMinor + q.setupMinor) * q.vatPercent) / 100));
      expect(q.firstYearMinor).toBe(q.annualMinor + q.setupMinor + q.vatMinor);
      expect(q.preparedFor.id).toMatch(/^ofc_/);
    });

    it("adds a dedicated cell to the quote and never offers a customer's own servers", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("chairman");
      const shared = (await api.getPlan()).quote;
      const plan = await api.chooseHosting({ choice: "dedicated", idempotencyKey: key() });
      const fee = plan.hosting.options.find((o) => o.id === "dedicated")!.feeMinor!;
      expect(plan.quote.hostingMinor).toBe(fee);
      expect(plan.quote.firstYearMinor).toBeGreaterThan(shared.firstYearMinor);
      const own = await failure(() =>
        api.chooseHosting({ choice: "own" as never, idempotencyKey: key() }),
      );
      expect(isApiError(own, "invalid_argument")).toBe(true);
    });

    it("keeps the hosting of the pilot's step and of the plan as one choice", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("chairman");
      await api.savePilotStep({
        step: "hosting",
        done: true,
        hosting: "dedicated",
        idempotencyKey: key(),
      });
      expect((await api.getPlan()).hosting.choice).toBe("dedicated");
    });

    it("is accepted once, and then hosting can no longer be changed here", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("chairman");
      const accepted = await api.acceptQuote({ idempotencyKey: key() });
      expect(accepted.quote.accepted).not.toBeNull();
      expect(accepted.can.accept).toBe(false);
      expect(reasonOf(await failure(() => api.acceptQuote({ idempotencyKey: key() })))).toBe(
        "already_accepted",
      );
      expect(
        reasonOf(
          await failure(() => api.chooseHosting({ choice: "dedicated", idempotencyKey: key() })),
        ),
      ).toBe("quote_accepted");
    });

    it("records a request for a briefing", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("chairman");
      expect((await api.getPlan()).briefingRequested).toBeNull();
      const plan = await api.requestBriefing({ idempotencyKey: key() });
      expect(plan.briefingRequested?.by.id).toMatch(/^ofc_/);
    });
  });

  it("replays a write with the same idempotency key", async () => {
    const { api } = make(authorityId);
    const k = key();
    const a = await api.requestBetaAccess({ ...form, idempotencyKey: k });
    const b = await api.requestBetaAccess({ ...form, idempotencyKey: k });
    expect(b.reference).toBe(a.reference);
  });
});
