import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, assistant, config, people, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { AI_CONSENT_MISSING } from "../../ai_consent/functions/ai-consent-rule.function";
import { onConsentChanged } from "../../ai_consent/listeners/consent-withdrawal.listener";
import { letters } from "../../../../../people/src/__tests__/testing";
import {
  opsWorld,
  soonSession,
  type OpsWorld,
} from "../../../../../scheduling/src/__tests__/test-world";
import { giveFamilyConsent } from "../../../../../../care/safety/src/__tests__/test-world";
import { parseAttributeSuggestions } from "../functions/capabilities.function";

/*
 * AI capabilities (run.ts): context is read from the owning services as the caller and only
 * allow-listed fields reach the engine. The test engine echoes the prompt it was sent, so these
 * assert exactly what a provider would have seen.
 *
 * Nothing about an athlete is read for AI without their AI "yes" (C9): Tariq's guardian gives it
 * in the Consent Centre (safety's read model gets Tariq and that guardian through its sync feed,
 * as people's events would deliver them).
 */

let A: OpsWorld;
let B: OpsWorld;
let athlete: string;
let lastName: string;
/** Tariq's guardian (Mona), who decides his AI consent (C9). */
let mona: AuthData;

const run = (who: AuthData, capability: string, over: Record<string, unknown> = {}) =>
  assistant.assistantRun(
    { idempotencyKey: idem(), capability, locale: "en", ...over },
    { authData: who },
  );
const enable = (w: OpsWorld) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );

beforeAll(async () => {
  A = await opsWorld("airun");
  B = await opsWorld("airunb");
  lastName = `Nasser${letters()}`;
  const made = await people.createAthlete(
    {
      idempotencyKey: idem(),
      athlete: {
        firstName: "Tariq",
        lastName,
        dateOfBirth: "2017-03-02",
        gender: "male",
        medicalNotes: "Asthma — inhaler in bag",
      },
      guardians: [
        {
          firstName: "Mona",
          lastName,
          email: `mona.${letters()}@example.com`,
          phone: "+971 50 111 2222",
          relationship: "mother",
          // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
          communication: { channels: ["email"], language: "en" },
        },
      ],
      documents: [],
      enrollment: null,
      membership: null,
    },
    { authData: A.owner },
  );
  athlete = made.athlete.id;
  mona = authAs({
    tenantID: A.tenantId,
    userID: made.guardians[0]!.userId,
    grants: [grant("guardian", A.rootPath)],
    name: "Mona Guardian",
  });
  // Safety's read model knows Tariq and his guardian (what people's athlete event carries).
  await safety.syncAthlete(
    {
      athleteId: athlete,
      scopePath: A.rootPath,
      firstName: "Tariq",
      lastName,
      dateOfBirth: "2017-03-02",
      athleteUserId: null,
      guardians: [{ userId: mona.userID, name: "Mona Guardian", isPrimary: true }],
      teams: [],
    },
    { authData: A.owner },
  );
});

/** Mona's Consent Centre decision on Academorix AI for Tariq (C9). */
const aiConsent = async (granted: boolean) => {
  await giveFamilyConsent(mona); // Tariq's family uses the app (first-use consent)
  return safety.setConsent(
    { idempotencyKey: idem(), athleteId: athlete, kind: "ai", granted },
    { authData: mona },
  );
};

describe("assistant run", () => {
  it("is refused while the academy's AI is off", async () => {
    await expect(run(A.owner, "coach.brief")).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("C9: without the athlete's AI consent nothing about him reaches the engine", async () => {
    await enable(A);
    await giveFamilyConsent(mona); // Tariq's family uses the app (first-use consent, 27 Nov 2026)
    // No decision yet = no: the capability about him is refused before any read.
    await expect(
      run(A.owner, "coach.player-summary", { subjectId: athlete }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: AI_CONSENT_MISSING });
    // The free question still answers, without his record (and without his name).
    const ask = await run(A.owner, "assistant.ask", {
      text: "How is he doing?",
      subjectKind: "athlete",
      subjectId: athlete,
    });
    expect(ask.text).toContain('"athleteWithoutAiConsent":true');
    expect(ask.text).not.toContain("Tariq");
    // Granted, then withdrawn: the withdrawal applies to the very next call.
    await aiConsent(true);
    expect((await run(A.owner, "coach.player-summary", { subjectId: athlete })).text).toContain(
      '"firstName":"Tariq"',
    );
    await aiConsent(false);
    await expect(
      run(A.owner, "coach.player-summary", { subjectId: athlete }),
    ).rejects.toMatchObject({ message: AI_CONSENT_MISSING });
  });

  it("C9: a withdrawal deletes the stored drafts about the child (review F9)", async () => {
    await enable(A);
    await aiConsent(true);
    const r = await run(A.owner, "coach.player-summary", { subjectId: athlete });
    expect((await assistant.assistantDraft({ id: r.draftId }, { authData: A.owner })).id).toBe(
      r.draftId,
    );
    await aiConsent(false);
    // The subscription's handler (delivered at least once; run here directly, twice).
    const occurredAt = new Date().toISOString();
    const msg = {
      version: 1 as const,
      dedupeKey: `consent:${athlete}:ai:${occurredAt}`,
      tenantId: A.tenantId,
      athleteId: athlete,
      kind: "ai",
      granted: false,
      occurredAt,
    };
    await onConsentChanged(msg);
    expect(await onConsentChanged(msg)).toEqual({ drafts: 0 });
    await expect(
      assistant.assistantDraft({ id: r.draftId }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    // Another kind, or a grant, deletes nothing.
    expect(await onConsentChanged({ ...msg, kind: "photo" })).toEqual({ drafts: 0 });
    expect(await onConsentChanged({ ...msg, granted: true })).toEqual({ drafts: 0 });
  });

  it("player at-a-glance: first name and age only — no medical notes, surname or guardian", async () => {
    await enable(A);
    await aiConsent(true);
    const r = await run(A.owner, "coach.player-summary", { subjectId: athlete });
    expect(r).toMatchObject({ capability: "coach.player-summary", aiGenerated: true });
    expect(r.id).toMatch(/^aic_/);
    expect(r.text).toContain('"firstName":"Tariq"');
    expect(r.text).not.toContain("Asthma");
    expect(r.text).not.toContain(lastName);
    expect(r.text).not.toContain("Mona");
    expect(r.text).not.toContain("2017-03-02");
  });

  it("replays the same answer for the same Idempotency-Key", async () => {
    const key = idem();
    const first = await run(A.owner, "coach.brief", { idempotencyKey: key });
    const again = await run(A.owner, "coach.brief", { idempotencyKey: key });
    expect(again.id).toBe(first.id);
  });

  it("session notes: the session and the coach's own notes, in the asked language", async () => {
    const eventId = await soonSession(A, 20);
    const r = await run(A.owner, "coach.session-notes", {
      subjectId: eventId,
      text: "Good pressing drill",
      locale: "ar",
    });
    expect(r.text).toContain("Training now");
    expect(r.text).toContain("Good pressing drill");
  });

  it("family week: a guardian gets only their own children", async () => {
    const r = await run(A.guardian, "family.week");
    expect(r.text).toContain('"children"');
    expect(r.text).not.toContain("Tariq");
  });

  it("family billing (spec 058 E.42): the payer's own wallet and invoices, read-only", async () => {
    const r = await run(A.guardian, "family.billing", { text: "Why was I charged twice?" });
    expect(r).toMatchObject({ capability: "family.billing", aiGenerated: true });
    expect(r.text).toContain('"children"');
    expect(r.text).toContain('"invoices"');
    expect(r.text).toContain("Why was I charged twice?");
    expect(r.text).not.toContain("payerUserId");
    expect(r.text).not.toContain("Tariq");
  });

  it("assistant.ask: a free question about the record on screen; never a medical record", async () => {
    const r = await run(A.owner, "assistant.ask", {
      text: "How is he doing?",
      subjectKind: "athlete",
      subjectId: athlete,
    });
    expect(r.text).toContain("How is he doing?");
    expect(r.text).toContain('"firstName":"Tariq"');
    expect(r.text).not.toContain("Asthma");
    await expect(run(A.owner, "assistant.ask")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(
      run(A.owner, "assistant.ask", { text: "Summarise", subjectKind: "medical", subjectId: "x" }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("onboarding structure: sends the description and the template lists, no academy records", async () => {
    await enable(A);
    const r = await run(A.owner, "onboarding.structure", {
      text: "1 branch in Jumeirah, football U8-U12",
    });
    expect(r.text).toContain("Jumeirah");
    expect(r.text).toContain('"sport":"football"');
    expect(r.text).not.toContain(lastName);
    // The test engine echoes, so nothing parses into a draft — the step falls back to manual.
    expect(r.structure).toBeNull();
  });

  it("validates capability, locale and subject", async () => {
    await expect(run(A.owner, "medical.summary")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(run(A.owner, "coach.brief", { locale: "fr" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(run(A.owner, "coach.player-summary")).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("onboarding guide: owner only, guided steps only, a message required", async () => {
    await enable(A);
    const r = await run(A.owner, "onboarding.guide", {
      subjectId: "structure",
      text: "One branch in Jumeirah",
    });
    expect(r).toMatchObject({ capability: "onboarding.guide", aiGenerated: true });
    await expect(
      run(A.coach, "onboarding.guide", { subjectId: "structure", text: "One branch" }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      run(A.owner, "onboarding.guide", { subjectId: "security", text: "Set a password" }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      run(A.owner, "onboarding.guide", { subjectId: "structure" }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("another academy cannot reach A's athlete through the assistant", async () => {
    await enable(B);
    // B has no AI "yes" for A's athlete (C9 is checked first, in B's academy): refused exactly as
    // an athlete that doesn't exist, so nothing is read and nothing tells A's athlete exists.
    const refused = { code: "failed_precondition", message: AI_CONSENT_MISSING };
    await expect(
      run(B.owner, "coach.player-summary", { subjectId: athlete }),
    ).rejects.toMatchObject(refused);
    await expect(
      run(B.owner, "coach.player-summary", { subjectId: newPublicId("athlete") }),
    ).rejects.toMatchObject(refused);
  });
});

describe("credits on the run result (ADR 0038, ai.credits.tokenPriced)", () => {
  const operator: AuthData = {
    ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
    secondFactor: "totp",
  };
  const tokenPriced = (value: boolean | null) =>
    config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: A.tenantId,
        key: "ai.credits.tokenPriced",
        value,
        reason: "test",
      },
      { authData: operator },
    );

  it("off: no credit figures; on: the answer's credits and what is left, from the ledger", async () => {
    await enable(A);
    await tokenPriced(false);
    try {
      const off = await run(A.owner, "coach.brief");
      expect(off).toMatchObject({
        credits: null,
        remaining: null,
        allowance: null,
        nearCap: false,
      });
      await tokenPriced(true);
      const on = await run(A.owner, "coach.brief");
      expect(on.credits).toBeGreaterThanOrEqual(1);
      const me = await ai.myAiCredits({ authData: A.owner });
      expect(on.remaining).toBe(me.remaining);
      expect(on.allowance).toBe(me.allowance);
    } finally {
      await tokenPriced(null);
    }
  });
});

describe("assessment suggestions", () => {
  it("keeps only real attributes of the sport, within range", () => {
    const out = parseAttributeSuggestions(
      JSON.stringify({
        rationale: "Sharper passing this month",
        suggestions: [
          { attribute: "passing", value: 72 },
          { attribute: "Passing", value: 75 },
          { attribute: "Telepathy", value: 50 },
          { attribute: "Shooting", value: 120 },
        ],
      }),
      "football",
    );
    expect(out.rationale).toBe("Sharper passing this month");
    expect(out.suggestions.map((s) => s.key)).toEqual(["pas"]);
    expect(parseAttributeSuggestions("not json", "football").suggestions).toEqual([]);
  });
});
