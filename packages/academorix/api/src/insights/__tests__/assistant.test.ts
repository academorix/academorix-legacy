import { describe, expect, it } from "vitest";

import {
  AI_CAP_MESSAGE,
  AI_OFF_MESSAGE,
  AI_TURN_BUDGET_MESSAGE,
  aiFailure,
  aiFailureOf,
  aiNotForRole,
  assistantLocale,
  ASSISTANT_DENIED_KINDS,
  createAssistantContextRegistry,
  isDeniedAssistantKind,
  sanitizeAssistantContext,
} from "../assistant";
import { ApiError } from "../../core/errors";

describe("assistant context guardrails", () => {
  it("never passes safeguarding or medical records", () => {
    for (const kind of [
      ...ASSISTANT_DENIED_KINDS,
      "Safeguarding",
      "medical-card",
      "safeguarding_note",
    ])
      expect(
        sanitizeAssistantContext({
          route: "/people/athletes/ath_adam",
          kind,
          recordId: "x",
          label: "Adam",
        }),
      ).toEqual({
        route: "/people/athletes/ath_adam",
        kind: null,
        recordId: null,
        label: null,
      });
  });

  it("drops the record on a safeguarding or medical route, whatever the kind", () => {
    for (const route of [
      "/health/safeguarding/sgc_1",
      "/health/medical",
      "/health/incidents/inc_adam_ankle",
      "/settings/safeguarding",
    ])
      expect(sanitizeAssistantContext({ route, kind: "athlete", recordId: "ath_adam" })).toEqual({
        route: "/",
        kind: null,
        recordId: null,
        label: null,
      });
  });

  it("keeps ordinary context", () => {
    expect(isDeniedAssistantKind("athlete")).toBe(false);
    expect(
      sanitizeAssistantContext({
        route: "/teams?x=1",
        kind: "team",
        recordId: "tea_u10",
        label: "U10",
      }),
    ).toEqual({ route: "/teams", kind: "team", recordId: "tea_u10", label: "U10" });
  });

  it("the panel's source chip never names a safeguarding or medical record", () => {
    // The chip is built from kind + label; a denied drawer over an athlete page leaves both
    // empty (not the athlete underneath, which would attach the concern to the athlete).
    const r = createAssistantContextRegistry();
    r.setRoute("/people/athletes/ath_adam");
    r.set({ kind: "athlete", recordId: "ath_adam", label: "Adam Haddad" });
    const concern = r.set({ kind: "safeguarding-case", recordId: "sgc_1", label: "Adam Haddad" });
    expect(r.current()).toMatchObject({ kind: null, recordId: null, label: null });
    concern();
    expect(r.current()).toMatchObject({ kind: "athlete", label: "Adam Haddad" });
    r.setRoute("/health/medical");
    expect(r.current()).toEqual({ route: "/", kind: null, recordId: null, label: null });
  });

  it("registry: innermost context wins, unregistering restores, denied kinds are dropped", () => {
    const r = createAssistantContextRegistry();
    const seen: string[] = [];
    r.subscribe(() => seen.push(r.current().kind ?? "route"));
    r.setRoute("/people/athletes");
    const page = r.set({ kind: "athlete-list" });
    const drawer = r.set({ kind: "athlete", recordId: "ath_adam", label: "Adam" });
    expect(r.current()).toMatchObject({
      route: "/people/athletes",
      kind: "athlete",
      recordId: "ath_adam",
    });
    const bad = r.set({ kind: "medical", recordId: "med_1" });
    expect(r.current()).toMatchObject({ kind: null, recordId: null, label: null });
    bad();
    drawer();
    expect(r.current().kind).toBe("athlete-list");
    page();
    expect(r.current()).toEqual({
      route: "/people/athletes",
      kind: null,
      recordId: null,
      label: null,
    });
    expect(seen.length).toBeGreaterThan(3);
  });
});

describe("assistant failures and locale", () => {
  it("maps the engine's stable refusals", () => {
    expect(aiFailure("failed_precondition", AI_OFF_MESSAGE)).toBe("off");
    expect(
      aiFailure("failed_precondition", "AI provider bedrock is not configured: set the X secret"),
    ).toBe("notConfigured");
    expect(aiFailure("resource_exhausted", AI_CAP_MESSAGE)).toBe("cap");
    expect(aiFailure("resource_exhausted", "too many attempts; try again later")).toBe("rate");
    expect(aiFailure("resource_exhausted", AI_TURN_BUDGET_MESSAGE)).toBe("budget");
    expect(
      aiFailure("invalid_argument", "The assistant never receives safeguarding or medical records"),
    ).toBe("denied");
    expect(aiFailure("not_found", "athlete not found")).toBe("notFound");
    expect(aiFailure("unavailable", "x")).toBe("generic");
  });

  it("tells the question's budget apart from a rate limit (ACA-2435)", () => {
    // The engine's TURN_BUDGET_SPENT and the loop's TURN_BUDGET, word for word.
    expect(AI_TURN_BUDGET_MESSAGE).toBe("This question used its AI budget");
    expect(aiFailure("resource_exhausted", "This question used its AI budget")).toBe("budget");
    // The loop ran out of steps without an answer.
    expect(aiFailure("unavailable", AI_TURN_BUDGET_MESSAGE)).toBe("budget");
    // Only the exact message: anything else stays what it was.
    expect(aiFailure("resource_exhausted", `${AI_TURN_BUDGET_MESSAGE}.`)).toBe("rate");
    expect(aiFailure("resource_exhausted", "this question used its ai budget")).toBe("rate");
    expect(aiFailure("resource_exhausted", AI_CAP_MESSAGE)).toBe("cap");
    expect(aiFailure("failed_precondition", AI_TURN_BUDGET_MESSAGE)).toBe("generic");
    expect(aiFailureOf(new ApiError("resource_exhausted", AI_TURN_BUDGET_MESSAGE))).toBe("budget");
    expect(aiFailureOf(new Error(AI_TURN_BUDGET_MESSAGE))).toBe("generic");
  });

  it("answers in the app's catalog language", () => {
    expect(assistantLocale("ar")).toBe("ar");
    expect(assistantLocale("ru")).toBe("ru");
    expect(assistantLocale("en-XA")).toBe("en");
    expect(assistantLocale("ar-XB")).toBe("ar");
  });
});

describe("AI not for this role (plan ai-full-scope §2)", () => {
  it("only the role reasons say 'not for this role'; a switch that is off does not", () => {
    expect(aiNotForRole({ reason: "minor_athlete" })).toBe(true);
    expect(aiNotForRole({ reason: "role_excluded" })).toBe(true);
    expect(aiNotForRole({ reason: "platform_off" })).toBe(false);
    expect(aiNotForRole({ reason: "academy_off" })).toBe(false);
    expect(aiNotForRole({ reason: null })).toBe(false);
    // Before the server answers, never claim the role has no AI.
    expect(aiNotForRole(undefined)).toBe(false);
  });
});
