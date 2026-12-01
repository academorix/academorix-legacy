import { describe, expect, it } from "vitest";

import { isLockedCell } from "#core/comms/notifications";
import {
  autoOpenTarget,
  branchAllowance,
  defaultStructure,
  runProgress,
  pickAppearance,
  resumeStep,
  seasonFromRange,
  stepState,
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
} from "../onboarding";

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
        expect(before.status === "complete" ? run.status : "complete").toBe("complete");
        if (before.status !== "complete" && run.status === "complete") completions++;
        expect(before.status === "in_progress" ? run.status : "in_progress").not.toBe(
          "not_started",
        );
      }
      expect(completions).toBeLessThanOrEqual(1);
      expect(seen.size === steps.length ? run.status : "complete").toBe("complete");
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
      expect(a === b ? picked : server).toBe(server);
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

describe("journey state (S20)", () => {
  const run = (over: Partial<RunState> = {}): RunState => ({ ...newRun("academy"), ...over });

  it("stepState: done, to finish, current, upcoming", () => {
    const r = run({
      completed: ["plan", "staff"],
      skipped: ["profile", "security"],
      answers: { staff: { invited: 0 }, security: { later: true } },
    });
    expect(stepState(r, "plan")).toBe("done");
    expect(stepState(r, "profile")).toBe("to_finish");
    expect(stepState(r, "sports")).toBe("upcoming");
    expect(stepState(r, "sports", {}, "sports")).toBe("current");
    expect(stepState(r, "profile", {}, "profile")).toBe("current");
  });

  it("security put off is to finish until something is enrolled, then done", () => {
    const later = run({ completed: ["security"], answers: { security: { later: true } } });
    expect(stepState(later, "security")).toBe("to_finish");
    expect(stepState(later, "security", { securityEnrolled: true })).toBe("done");
    const skipped = run({ skipped: ["security"] });
    expect(stepState(skipped, "security")).toBe("to_finish");
    expect(stepState(skipped, "security", { securityEnrolled: true })).toBe("done");
    const enrolled = run({ completed: ["security"], answers: { security: { later: false } } });
    expect(stepState(enrolled, "security")).toBe("done");
    // Enrolled but not reached: not done yet.
    expect(stepState(run(), "security", { securityEnrolled: true })).toBe("upcoming");
  });

  it("staff with no invite sent is to finish; the live fact beats the saved answer", () => {
    const r = run({ completed: ["staff"], answers: { staff: { invited: 0 } } });
    expect(stepState(r, "staff")).toBe("to_finish");
    expect(stepState(r, "staff", { invitesSent: 2 })).toBe("done");
    const sent = run({ completed: ["staff"], answers: { staff: { invited: 3 } } });
    expect(stepState(sent, "staff")).toBe("done");
    expect(stepState(sent, "staff", { invitesSent: 0 })).toBe("to_finish");
  });

  it("a skipped step is to finish, a step completed after a skip is done", () => {
    let r = reduceRun(run(), { kind: "skip", stepId: "branding" });
    expect(stepState(r, "branding")).toBe("to_finish");
    r = reduceRun(r, { kind: "complete", stepId: "branding", answers: {} });
    expect(stepState(r, "branding")).toBe("done");
  });

  it("resumeStep: finish when complete, else the step last seen, else the current step", () => {
    const r = run({ status: "in_progress", currentStep: "staff" });
    expect(resumeStep(r, "profile")).toBe("profile");
    expect(resumeStep(r, null)).toBe("staff");
    expect(resumeStep(r, undefined)).toBe("staff");
    expect(resumeStep(r, "language")).toBe("staff"); // not a step of this journey
    expect(resumeStep(r, "nonsense")).toBe("staff");
    expect(resumeStep({ ...r, status: "complete", currentStep: null }, "profile")).toBe("finish");
    expect(resumeStep({ ...r, currentStep: null }, null)).toBeNull();
  });

  it("runProgress counts done and to finish apart", () => {
    const r = run({
      completed: ["plan", "profile", "staff"],
      skipped: ["security", "sports"],
      answers: { staff: { invited: 0 } },
    });
    expect(runProgress(r)).toEqual({ done: 2, toFinish: 3, upcoming: 4, total: 9 });
    expect(runProgress(r, { securityEnrolled: true, invitesSent: 1 })).toEqual({
      done: 4,
      toFinish: 1,
      upcoming: 4,
      total: 9,
    });
    expect(runProgress(newRun("personal"))).toEqual({
      done: 0,
      toFinish: 0,
      upcoming: 6,
      total: 6,
    });
  });
});

describe("defaultStructure (M15, M6, T6)", () => {
  const today = new Date("2026-11-11T10:00:00Z");
  it("names the main branch after the academy, in the country's capital, with no teams", () => {
    const d = defaultStructure({ academyName: "  Al  Noor   Academy ", country: "AE", today });
    expect(d.branchName).toBe("Al Noor Academy");
    expect(d.city).toBe("Abu Dhabi");
    expect(d.season.name).toBe("2026/27");
    expect(d.teams).toEqual([]);
  });
  it("has no city for an unlisted country and caps the name at 80", () => {
    expect(defaultStructure({ academyName: "x", country: "FR", today }).city).toBeNull();
    expect(
      defaultStructure({ academyName: "a".repeat(120), country: "SA", today }).branchName,
    ).toHaveLength(80);
    expect(defaultStructure({ academyName: "x", country: "SA", today }).city).toBe("Riyadh");
  });
});

describe("seasonFromRange (mirrors validateSeason)", () => {
  it("accepts a January to December season and fixes the age cut-off", () => {
    expect(seasonFromRange(" 2027 ", "2027-01-01", "2027-12-31")).toEqual({
      ok: true,
      season: {
        name: "2027",
        startsOn: "2027-01-01",
        endsOn: "2027-12-31",
        ageCutoff: "2027-12-31",
      },
    });
  });
  it("refuses what the server refuses", () => {
    const bad = (n: string, a: string, b: string) => {
      const r = seasonFromRange(n, a, b);
      return r.ok ? null : r.problem;
    };
    expect(bad(" ", "2027-01-01", "2027-12-31")).toBe("name_required");
    expect(bad("x".repeat(41), "2027-01-01", "2027-12-31")).toBe("name_too_long");
    expect(bad("S", "2027-13-40", "2027-12-31")).toBe("bad_date");
    expect(bad("S", "2027-01-01", "27-12-31")).toBe("bad_date");
    expect(bad("S", "2027-06-01", "2027-06-01")).toBe("end_not_after_start");
    expect(bad("S", "2027-06-02", "2027-06-01")).toBe("end_not_after_start");
  });
  it("with existing seasons: no overlap, no repeated name, archived ones ignored", () => {
    const have = [{ name: "2026/27", startsOn: "2026-09-01", endsOn: "2027-06-30" }];
    expect(seasonFromRange("Next", "2027-06-30", "2027-12-31", have)).toMatchObject({
      ok: false,
      problem: "overlaps",
    });
    expect(seasonFromRange("2026/27 ", "2027-07-01", "2027-12-31", have)).toMatchObject({
      ok: false,
      problem: "name_taken",
    });
    expect(
      seasonFromRange("Next", "2027-01-01", "2027-12-31", [{ ...have[0]!, archived: true }]),
    ).toMatchObject({ ok: true });
  });
});

describe("branchAllowance", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `B${i}` }));
  it("counts named rows against the limit and never drops one", () => {
    expect(branchAllowance(rows(1), 2)).toEqual({
      used: 1,
      limit: 2,
      atLimit: false,
      over: 0,
      canAdd: true,
    });
    expect(branchAllowance(rows(2), 2)).toMatchObject({ atLimit: true, canAdd: false, over: 0 });
    expect(branchAllowance(rows(4), 2)).toMatchObject({ used: 4, over: 2, canAdd: false });
  });
  it("blank rows are not used; no limit never fills", () => {
    expect(branchAllowance([{ name: "A" }, { name: "  " }], 2).used).toBe(1);
    expect(branchAllowance(rows(50), null)).toMatchObject({
      atLimit: false,
      over: 0,
      canAdd: true,
    });
  });
});

describe("pickAppearance (newest wins)", () => {
  const a = (mode: string, updatedAt: string | null) => ({ mode, updatedAt });
  it("a newer local choice beats an older server copy, and the reverse", () => {
    expect(
      pickAppearance(a("dark", "2026-11-11T10:00:00Z"), a("light", "2026-11-11T09:00:00Z")),
    ).toEqual(a("dark", "2026-11-11T10:00:00Z"));
    expect(
      pickAppearance(a("dark", "2026-11-11T08:00:00Z"), a("light", "2026-11-11T09:00:00Z")),
    ).toEqual(a("light", "2026-11-11T09:00:00Z"));
  });
  it("ties and untimed copies keep the server's; either side may be null", () => {
    expect(
      pickAppearance(a("dark", "2026-11-11T09:00:00Z"), a("light", "2026-11-11T09:00:00Z"))?.mode,
    ).toBe("light");
    expect(pickAppearance(a("dark", null), a("light", ""))?.mode).toBe("light");
    expect(pickAppearance(a("dark", "2026-11-11T09:00:00Z"), a("light", ""))?.mode).toBe("dark");
    expect(pickAppearance(null, a("light", null))?.mode).toBe("light");
    expect(pickAppearance(a("dark", null), null)?.mode).toBe("dark");
    expect(pickAppearance(null, null)).toBeNull();
  });
});

describe("autoOpenTarget", () => {
  const sum = (academy: [boolean, string | null] | null, personal: [boolean, string | null]) => ({
    academy: academy ? { autoOpen: academy[0], runId: academy[1] } : null,
    personal: { autoOpen: personal[0], runId: personal[1] },
  });
  const never = () => false;
  it("the academy journey goes first", () => {
    expect(autoOpenTarget(sum([true, "a1"], [true, "p1"]), "/", never)).toEqual({
      path: "/onboarding/academy",
      runId: "a1",
    });
  });
  it("the personal one only when there is no academy run", () => {
    expect(autoOpenTarget(sum(null, [true, "p1"]), "/", never)?.path).toBe("/onboarding/personal");
    expect(autoOpenTarget(sum([false, "a1"], [true, "p1"]), "/", never)).toBeNull();
    expect(autoOpenTarget(sum([true, null], [true, "p1"]), "/", never)?.path).toBe(
      "/onboarding/personal",
    );
  });
  it("never on a journey route, without a summary, or twice for a run", () => {
    expect(
      autoOpenTarget(sum([true, "a1"], [false, null]), "/onboarding/academy", never),
    ).toBeNull();
    expect(autoOpenTarget(undefined, "/", never)).toBeNull();
    expect(autoOpenTarget(null, "/", never)).toBeNull();
    expect(autoOpenTarget(sum([true, "a1"], [false, null]), "/", (id) => id === "a1")).toBeNull();
    expect(autoOpenTarget(sum([false, "a1"], [false, "p1"]), "/people", never)).toBeNull();
  });
});
