import { describe, expect, it } from "vitest";

import { isLockedCell } from "./notifications";
import {
  ACADEMY_STEPS,
  arrivalStepsFor,
  newArrivalRun,
  COLOUR_PRESETS,
  onboardingTax,
  normaliseVatNumber,
  parseInviteEmails,
  vatNumberValid,
  vatRegistrable,
  defaultSeason,
  journeySteps,
  newRun,
  onboardingNotificationDefaults,
  parseStructureDraft,
  PERSONAL_STEPS,
  pickDraft,
  reduceRun,
  RunTransitionError,
  shouldAutoOpen,
  stepWriteKey,
  templateTeams,
  tourDone,
  TOUR_NOT_SHOWN,
  TOUR_SKIPPED,
  type DraftEnvelope,
  type RunAction,
  type RunState,
  type StepId,
} from "./onboarding";

/* A small deterministic PRNG so the "random sequence" properties are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("journey definitions (Property 1)", () => {
  it("personal: five steps on both surfaces, the welcome tour last and on the console only", () => {
    expect(journeySteps("personal", "console")).toEqual([
      "language",
      "appearance",
      "notifications",
      "preferences",
      "security",
      "tour",
    ]);
    expect(journeySteps("personal", "mobile")).toEqual([
      "language",
      "appearance",
      "notifications",
      "preferences",
      "security",
    ]);
  });

  it("the welcome tour is done once completed as seen or skipped, never when only the app ran it", () => {
    const base = newRun("personal");
    expect(tourDone(null)).toBe(false);
    expect(tourDone(base)).toBe(false);
    const seen = reduceRun(base, { kind: "complete", stepId: "tour", answers: { shown: true } });
    expect(tourDone(seen)).toBe(true);
    expect(tourDone(reduceRun(base, { kind: "skip", stepId: "tour" }))).toBe(true);
    const fromApp = reduceRun(base, { kind: "complete", stepId: "tour", answers: TOUR_NOT_SHOWN });
    expect(tourDone(fromApp)).toBe(false);
    // skip after TOUR_NOT_SHOWN: a bare skip changes nothing, the skipped answer settles it
    expect(tourDone(reduceRun(fromApp, { kind: "skip", stepId: "tour" }))).toBe(false);
    expect(
      tourDone(reduceRun(fromApp, { kind: "complete", stepId: "tour", answers: TOUR_SKIPPED })),
    ).toBe(true);
    // The console can still record it afterwards.
    expect(
      tourDone(reduceRun(fromApp, { kind: "complete", stepId: "tour", answers: { shown: true } })),
    ).toBe(true);
  });

  it("a run finished before the tour step existed still owes the tour, and accepts it", () => {
    const old: RunState = {
      ...newRun("personal"),
      status: "complete",
      currentStep: null,
      completed: ["language", "appearance", "notifications", "preferences", "security"],
    };
    expect(tourDone(old)).toBe(false);
    const after = reduceRun(old, { kind: "complete", stepId: "tour", answers: { shown: true } });
    expect(after.status).toBe("complete");
    expect(tourDone(after)).toBe(true);
  });

  it("academy: the essentials on the console, none on the app", () => {
    expect(journeySteps("academy", "console")).toEqual(ACADEMY_STEPS);
    // One journey: security and the plan come first, then the academy steps.
    expect(ACADEMY_STEPS.slice(0, 3)).toEqual(["security", "plan", "profile"]);
    expect(journeySteps("academy", "mobile")).toEqual([]);
  });
});

describe("arrival journey (spec 057 §6.3)", () => {
  const steps = (
    roles: Parameters<typeof arrivalStepsFor>[0]["roles"],
    permissions: string[] = [],
  ) => arrivalStepsFor({ roles, permissions });

  it("runs on the app only", () => {
    expect(journeySteps("arrival", "console")).toEqual([]);
    expect(journeySteps("arrival", "mobile")).toEqual([
      "profile",
      "children",
      "athlete",
      "roster",
      "frontDesk",
    ]);
  });

  it("profile always; one step per persona the member holds, in definition order", () => {
    expect(steps([])).toEqual(["profile"]);
    expect(steps(["parent_guardian"])).toEqual(["profile", "children"]);
    expect(steps(["athlete"])).toEqual(["profile", "athlete"]);
    expect(steps(["coach"])).toEqual(["profile", "roster"]);
    expect(steps(["head_coach"])).toEqual(["profile", "roster"]);
    expect(steps(["front_desk"])).toEqual(["profile", "frontDesk"]);
    expect(steps(["viewer"], ["reception.checkin"])).toEqual(["profile", "frontDesk"]);
    expect(steps(["front_desk", "coach", "parent_guardian"])).toEqual([
      "profile",
      "children",
      "roster",
      "frontDesk",
    ]);
    expect(steps(["owner", "admin", "finance"])).toEqual(["profile"]);
  });

  it("a new run skips the steps that don't apply and starts at the first that does", () => {
    const run = newArrivalRun(["profile", "roster"]);
    expect(run.skipped).toEqual(["children", "athlete", "frontDesk"]);
    expect(run.currentStep).toBe("profile");
    const after = reduceRun(reduceRun(run, { kind: "complete", stepId: "profile", answers: {} }), {
      kind: "skip",
      stepId: "roster",
    });
    expect(after.status).toBe("complete");
  });
});

describe("runs advance monotonically (Property 3)", () => {
  it("completing or skipping every step completes the run exactly once", () => {
    const rand = rng(45);
    for (let trial = 0; trial < 200; trial++) {
      const journey = rand() < 0.5 ? "personal" : "academy";
      const steps: readonly StepId[] = journey === "personal" ? PERSONAL_STEPS : ACADEMY_STEPS;
      let run: RunState = newRun(journey);
      let completions = 0;
      let seen = new Set<StepId>();
      for (let i = 0; i < 30; i++) {
        const step = steps[Math.floor(rand() * steps.length)]!;
        const r = rand();
        const action: RunAction =
          r < 0.45
            ? { kind: "complete", stepId: step, answers: { i } }
            : r < 0.85
              ? { kind: "skip", stepId: step }
              : r < 0.95
                ? { kind: "finish_later" }
                : { kind: "resume" };
        const before = run;
        run = reduceRun(run, action);
        const done = new Set([...run.completed, ...run.skipped]);
        for (const s of seen) expect(done.has(s)).toBe(true); // completed ∪ skipped only grows
        seen = done;
        if (before.status === "complete") expect(run.status).toBe("complete");
        if (before.status !== "complete" && run.status === "complete") completions++;
        if (before.status === "in_progress") expect(run.status).not.toBe("not_started");
      }
      expect(completions).toBeLessThanOrEqual(1);
      if (seen.size === steps.length) expect(run.status).toBe("complete");
    }
  });

  it("finish later keeps the run in progress and stops auto-open; continuing re-enables it", () => {
    let run = newRun("personal");
    expect(shouldAutoOpen(run)).toBe(true);
    run = reduceRun(run, { kind: "complete", stepId: "language", answers: { locale: "ar" } });
    expect(run).toMatchObject({ status: "in_progress", currentStep: "appearance" });
    expect(shouldAutoOpen(run)).toBe(true);
    run = reduceRun(run, { kind: "finish_later" }, new Date("2026-10-04T10:00:00Z"));
    expect(run.status).toBe("in_progress");
    expect(shouldAutoOpen(run)).toBe(false);
    run = reduceRun(run, { kind: "resume" });
    expect(shouldAutoOpen(run)).toBe(true);
  });

  it("a skipped step can be completed later; an unknown step is refused", () => {
    let run = reduceRun(newRun("personal"), { kind: "skip", stepId: "language" });
    expect(run.skipped).toEqual(["language"]);
    run = reduceRun(run, { kind: "complete", stepId: "language", answers: {} });
    expect(run.skipped).toEqual([]);
    expect(run.completed).toEqual(["language"]);
    expect(() => reduceRun(run, { kind: "skip", stepId: "fees" })).toThrow(RunTransitionError);
  });

  it("the step's draft is cleared when the step is finished", () => {
    const draft: DraftEnvelope = {
      stepId: "language",
      answers: { locale: "ar" },
      updatedAt: "2026-10-04T10:00:00Z",
      device: "console",
    };
    const run = reduceRun(
      { ...newRun("personal"), draft },
      { kind: "complete", stepId: "language", answers: { locale: "ar" } },
    );
    expect(run.draft).toBeNull();
    expect(run.answers.language).toEqual({ locale: "ar" });
  });
});

describe("resume is newest-wins (Property 2)", () => {
  const env = (at: string, device: "console" | "mobile"): DraftEnvelope => ({
    stepId: "appearance",
    answers: { at },
    updatedAt: at,
    device,
  });

  it("picks the draft with the greatest updatedAt; ties keep the server's", () => {
    const rand = rng(2);
    for (let i = 0; i < 200; i++) {
      const a = new Date(Date.UTC(2026, 9, 4, 0, 0, Math.floor(rand() * 600))).toISOString();
      const b = new Date(Date.UTC(2026, 9, 4, 0, 0, Math.floor(rand() * 600))).toISOString();
      const server = env(a, "mobile");
      const local = env(b, "console");
      const picked = pickDraft(server, local)!;
      expect(Date.parse(picked.updatedAt)).toBe(Math.max(Date.parse(a), Date.parse(b)));
      if (a === b) expect(picked).toBe(server);
    }
    expect(pickDraft(null, null)).toBeNull();
    expect(pickDraft(env("2026-10-04T00:00:00Z", "mobile"), null)?.device).toBe("mobile");
  });
});

describe("defaults", () => {
  it("notifications: push for schedule, safety, payments; email for payments, documents; marketing off", () => {
    const d = onboardingNotificationDefaults();
    expect(d.schedule).toEqual({ push: true, email: false });
    expect(d.safeguarding.push).toBe(true);
    expect(d.payments).toEqual({ push: true, email: true });
    expect(d.documents).toEqual({ push: false, email: true });
    expect(d.marketing).toEqual({ push: false, email: false });
    // The step never turns a mandatory cell off: those cells are shown locked instead.
    expect(isLockedCell("safeguarding", "email")).toBe(true);
  });

  it("tax follows the country (commerce's regime table)", () => {
    expect(onboardingTax("AE")).toEqual({ rateBps: 500, taxNumberRequired: true, zatca: false });
    expect(onboardingTax("SA")).toEqual({ rateBps: 1500, taxNumberRequired: true, zatca: true });
    expect(onboardingTax("KW")).toEqual({ rateBps: 0, taxNumberRequired: false, zatca: false });
  });

  it("presets carry neutral Product Names only", () => {
    const ids = COLOUR_PRESETS.map((p) => p.id);
    expect(ids[0]).toBe("academy");
    for (const banned of ["airbnb", "coinbase", "discord", "netflix", "rabbit", "spotify", "uber"])
      expect(ids).not.toContain(banned);
  });

  it("templates create the chosen age groups per sport, capped", () => {
    expect(
      templateTeams([
        { sport: "football", ageGroups: ["U10", "U8"] },
        { sport: "swimming", ageGroups: ["U12"] },
      ]),
    ).toEqual([
      { sport: "football", ageGroup: "U8" },
      { sport: "football", ageGroup: "U10" },
      { sport: "swimming", ageGroup: "U12" },
    ]);
    expect(templateTeams([{ sport: "football", ageGroups: ["U8", "U10", "U12"] }], 2)).toHaveLength(
      2,
    );
  });

  it("the first season is the school year", () => {
    expect(defaultSeason(new Date("2026-10-04T00:00:00Z"))).toEqual({
      name: "2026/27",
      startsOn: "2026-10-04",
      endsOn: "2027-06-30",
    });
    expect(defaultSeason(new Date("2026-06-10T00:00:00Z")).startsOn).toBe("2026-09-01");
    expect(defaultSeason(new Date("2027-02-01T00:00:00Z"))).toMatchObject({
      name: "2026/27",
      endsOn: "2027-06-30",
    });
  });

  it("owner-write keys are deterministic and valid idempotency keys", () => {
    const k = stepWriteKey("onr_01JQ", "structure", "team:football/U10");
    expect(k).toBe(stepWriteKey("onr_01JQ", "structure", "team:football/U10"));
    expect(k).toMatch(/^[A-Za-z0-9_.:-]{8,128}$/);
  });
});

describe("VAT registration (owner asks 2026-10-17 §5)", () => {
  it("validates each country's format", () => {
    expect(vatNumberValid("AE", "100 1234 5678 9012")).toBe(true);
    expect(vatNumberValid("AE", "200123456789012")).toBe(false);
    expect(vatNumberValid("SA", "300000000000003")).toBe(true);
    expect(vatNumberValid("SA", "300000000000004")).toBe(false);
    expect(vatNumberValid("BH", "123456789012345")).toBe(true);
    expect(vatNumberValid("BH", "12345678901234")).toBe(false);
    expect(vatNumberValid("EG", "123-456-789")).toBe(true);
    expect(vatNumberValid("OM", "om1234567890")).toBe(true);
    expect(vatNumberValid("OM", "1234567890")).toBe(false);
  });

  it("countries without VAT have no number to give", () => {
    expect(vatRegistrable("QA")).toBe(false);
    expect(vatRegistrable("KW")).toBe(false);
    expect(vatNumberValid("KW", "123456789012345")).toBe(false);
    expect(normaliseVatNumber(" om-12 ")).toBe("OM12");
  });
});

describe("invite emails", () => {
  it("splits pasted lists, keeps address-book addresses, de-duplicates", () => {
    expect(parseInviteEmails("a@x.co, B@x.co;\nOmar Khan <omar@x.co> a@x.co nope")).toEqual({
      emails: ["a@x.co", "b@x.co", "omar@x.co"],
      invalid: ["nope"],
    });
    expect(parseInviteEmails("  ")).toEqual({ emails: [], invalid: [] });
  });
});

describe("parseStructureDraft (row 20.10)", () => {
  it("keeps known sports, their own age groups in template order and distinct branches", () => {
    const d = parseStructureDraft(
      'Sure: {"branches":["Jumeirah"," jumeirah ","Al Barsha"],"seasonName":"2026/27",' +
        '"sports":[{"sport":"Football","ageGroups":["u12","U8","U99"]},{"sport":"generic","ageGroups":["U8"]},' +
        '{"sport":"chess","ageGroups":["U8"]},{"sport":"football","ageGroups":["U14"]}]}',
    );
    expect(d).toEqual({
      branches: ["Jumeirah", "Al Barsha"],
      seasonName: "2026/27",
      sports: [{ sport: "football", ageGroups: ["U8", "U12"] }],
    });
  });

  it("returns null for broken or empty answers", () => {
    expect(parseStructureDraft("no json here")).toBeNull();
    expect(parseStructureDraft("{not json}")).toBeNull();
    expect(parseStructureDraft('{"branches":[],"sports":[{"sport":"chess"}]}')).toBeNull();
  });

  it("caps branch count and name length", () => {
    const many = Array.from({ length: 15 }, (_, i) => `B${i} ${"x".repeat(100)}`);
    const d = parseStructureDraft(JSON.stringify({ branches: many, seasonName: null, sports: [] }));
    expect(d?.branches).toHaveLength(10);
    expect(d?.branches[0]).toHaveLength(80);
    expect(d?.seasonName).toBeNull();
  });
});
