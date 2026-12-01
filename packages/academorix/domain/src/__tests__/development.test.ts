import { describe, expect, it } from "vitest";

import {
  ageFromAgeGroup,
  batteryFor,
  canReadScoutingNote,
  canReadWatchList,
  cardProposalForPb,
  certificateShareDecision,
  checkAwardIssue,
  checkTrialInvite,
  buildCertificate,
  detectPersonalBests,
  evaluatePromotion,
  formatTestValue,
  normBand,
  normFor,
  parseTestValue,
  percentileFor,
  PERFORMANCE_TESTS,
  promotionConfidence,
  rateAgainstNorm,
  shareableCertificate,
  sport,
  trendOf,
  validatePathway,
  validateTestValue,
  type AwardTemplate,
} from "../index";

describe("performance tests", () => {
  it("picks the battery by sport and age from the registry", () => {
    expect(batteryFor(sport("football").performance, 9)).toEqual([
      "sprint_20m",
      "agility_505",
      "vertical_jump",
    ]);
    expect(batteryFor(sport("football").performance, 14)).toContain("yoyo_ir1");
    // An age group resolves by its upper age: U12 = 11-year-olds; U13 = 12.
    expect(batteryFor(sport("football").performance, "U12 Girls")).not.toContain("yoyo_ir1");
    expect(batteryFor(sport("football").performance, "U13")).toContain("yoyo_ir1");
    expect(batteryFor(sport("swimming").performance, "U15")).toContain("swim_100_free");
    expect(ageFromAgeGroup("Senior")).toBeNull();
  });

  it("validates, parses and formats values per test", () => {
    const sprint = PERFORMANCE_TESTS.sprint_20m;
    expect(validateTestValue(sprint, 3.4)).toBeNull();
    expect(validateTestValue(sprint, 34)).toMatch(/between/);
    expect(parseTestValue(sprint, "3,456")).toBe(3.46);
    expect(parseTestValue(PERFORMANCE_TESTS.swim_100_free, "1:04.1")).toBe(64.1);
    expect(formatTestValue(PERFORMANCE_TESTS.swim_100_free, 64.1)).toBe("1:04.10");
    expect(formatTestValue(PERFORMANCE_TESTS.vertical_jump, 38)).toBe("38 cm");
  });
});

describe("norms", () => {
  it("orders anchors by performance for both directions", () => {
    const sprint = normFor("sprint_20m", "male", 10);
    expect(sprint.p90).toBeLessThan(sprint.p50); // faster = better
    const jump = normFor("vertical_jump", "female", 10);
    expect(jump.p90).toBeGreaterThan(jump.p50);
  });

  it("scores the median at P50, the anchors exactly, and clamps extremes", () => {
    const row = normFor("sprint_20m", "male", 10);
    expect(percentileFor(row, row.p50)).toBe(50);
    expect(percentileFor(row, row.p90)).toBe(90);
    expect(percentileFor(row, row.p10)).toBe(10);
    expect(percentileFor(row, 2.6)).toBe(99);
    expect(percentileFor(row, 7)).toBe(1);
  });

  it("differs by gender and age", () => {
    expect(normFor("vertical_jump", "male", 14).p50).toBeGreaterThan(
      normFor("vertical_jump", "female", 14).p50,
    );
    expect(normFor("swim_50_free", "male", 16).p50).toBeLessThan(
      normFor("swim_50_free", "male", 10).p50,
    );
  });

  it("bands percentiles", () => {
    expect(normBand(95)).toBe("excellent");
    expect(normBand(80)).toBe("above");
    expect(normBand(50)).toBe("average");
    expect(normBand(12)).toBe("below");
    expect(normBand(3)).toBe("well_below");
    expect(rateAgainstNorm("sprint_20m", "male", null, 3.4)).toBeNull();
  });
});

describe("personal bests", () => {
  const history = [
    { testKey: "sprint_20m", value: 3.9, recordedAt: "2026-06-01T08:00:00Z" },
    { testKey: "sprint_20m", value: 3.8, recordedAt: "2026-07-01T08:00:00Z" },
    { testKey: "vertical_jump", value: 30, recordedAt: "2026-07-01T08:00:00Z" },
  ];

  it("detects PBs in the test's direction and ignores ties", () => {
    const pbs = detectPersonalBests(history, [
      { testKey: "sprint_20m", value: 3.72 },
      { testKey: "vertical_jump", value: 30 },
    ]);
    expect(pbs).toEqual([
      { testKey: "sprint_20m", value: 3.72, previous: 3.8, improvement: 0.08, baseline: false },
    ]);
    expect(
      detectPersonalBests(history, [{ testKey: "vertical_jump", value: 33 }])[0],
    ).toMatchObject({
      value: 33,
      improvement: 3,
    });
    expect(detectPersonalBests(history, [{ testKey: "sprint_20m", value: 3.85 }])).toEqual([]);
  });

  it("treats a first result as a baseline and keeps only the batch's best", () => {
    const pbs = detectPersonalBests(history, [
      { testKey: "agility_505", value: 2.9 },
      { testKey: "agility_505", value: 2.8 },
    ]);
    expect(pbs).toEqual([
      { testKey: "agility_505", value: 2.8, previous: null, improvement: null, baseline: true },
    ]);
  });

  it("reports the trend in performance terms", () => {
    const t = trendOf(PERFORMANCE_TESTS.sprint_20m, [
      ...history.filter((h) => h.testKey === "sprint_20m"),
      { testKey: "sprint_20m", value: 3.7, recordedAt: "2026-08-01T08:00:00Z" },
    ]);
    expect(t.direction).toBe("improving");
    expect(t.changePct).toBeGreaterThan(0);
    expect(trendOf(PERFORMANCE_TESTS.sprint_20m, history.slice(0, 1)).direction).toBe(
      "insufficient",
    );
    const flat = trendOf(PERFORMANCE_TESTS.vertical_jump, [
      { testKey: "vertical_jump", value: 30, recordedAt: "2026-06-01T08:00:00Z" },
      { testKey: "vertical_jump", value: 30.2, recordedAt: "2026-07-01T08:00:00Z" },
    ]);
    expect(flat.direction).toBe("steady");
  });

  it("proposes card changes: swim times directly, ratings capped and only upwards", () => {
    const swim = sport("swimming");
    expect(
      cardProposalForPb({
        sportKey: "swimming",
        testKey: "swim_50_free",
        value: 31.2,
        percentile: 70,
        attributes: { free50: 32.05 },
        attributeDefs: swim.attributeSet.attributes,
        basis: "PB",
      }),
    ).toEqual({ attribute: "free50", from: 32.05, to: 31.2, basis: "PB" });
    expect(
      cardProposalForPb({
        sportKey: "swimming",
        testKey: "swim_50_free",
        value: 33,
        percentile: 40,
        attributes: { free50: 32.05 },
        attributeDefs: swim.attributeSet.attributes,
        basis: "PB",
      }),
    ).toBeNull();
    const football = sport("football");
    const p = cardProposalForPb({
      sportKey: "football",
      testKey: "sprint_20m",
      value: 3.3,
      percentile: 95,
      attributes: { pac: 60 },
      attributeDefs: football.attributeSet.attributes,
      basis: "PB",
    });
    expect(p).toEqual({ attribute: "pac", from: 60, to: 65, basis: "PB" });
    // Not mapped for this sport → nothing.
    expect(
      cardProposalForPb({
        sportKey: "football",
        testKey: "vertical_jump",
        value: 50,
        percentile: 99,
        attributes: {},
        attributeDefs: football.attributeSet.attributes,
        basis: "PB",
      }),
    ).toBeNull();
  });
});

describe("pathways and scouting", () => {
  it("validates stages", () => {
    expect(validatePathway({ name: "", stages: [] })).toHaveLength(2);
    expect(
      validatePathway({
        name: "Football",
        stages: [
          { key: "a", label: "Grassroots", teamIds: ["tea_1"], criteria: {} },
          { key: "b", label: "Elite", teamIds: ["tea_1"], criteria: {} },
        ],
      })[0],
    ).toMatch(/one stage/);
  });

  it("evaluates promotion; missing data never passes", () => {
    const criteria = {
      minAge: 10,
      minAttendancePct: 80,
      tests: [{ testKey: "sprint_20m", minPercentile: 60 }],
      coachRecommendation: true,
    };
    const ok = evaluatePromotion(criteria, {
      age: 11,
      attendancePct: 90,
      monthsInStage: 8,
      percentiles: { sprint_20m: 72 },
      overall: null,
      recommended: true,
    });
    expect(ok.eligible).toBe(true);
    const missing = evaluatePromotion(criteria, {
      age: 11,
      attendancePct: null,
      monthsInStage: 8,
      percentiles: {},
      overall: null,
      recommended: true,
    });
    expect(missing.eligible).toBe(false);
    expect(missing.checks.filter((c) => c.met === null)).toHaveLength(2);
    // Confidence explains the gaps: all four criteria have data → high; two of four → medium.
    expect(promotionConfidence(ok)).toMatchObject({ level: "high", evidence: 4, missing: [] });
    const mid = promotionConfidence(missing);
    expect(mid.level).toBe("medium");
    expect(mid.missing).toHaveLength(2);
    expect(promotionConfidence({ eligible: false, checks: [], metCount: 0 }).level).toBe("low");
  });

  it("restricts scouting notes and watch lists", () => {
    const coach = { userId: "usr_coach", canReadShared: true, isPanel: false };
    const panel = { userId: "usr_hd", canReadShared: true, isPanel: true };
    const outsider = { userId: "usr_x", canReadShared: false, isPanel: false };
    const note = (visibility: "private" | "coaches" | "panel") => ({
      authorUserId: "usr_author" as const,
      visibility,
    });
    expect(canReadScoutingNote(note("private"), coach)).toBe(false);
    expect(canReadScoutingNote(note("private"), { ...outsider, userId: "usr_author" })).toBe(true);
    expect(canReadScoutingNote(note("coaches"), coach)).toBe(true);
    expect(canReadScoutingNote(note("coaches"), outsider)).toBe(false);
    expect(canReadScoutingNote(note("panel"), coach)).toBe(false);
    expect(canReadScoutingNote(note("panel"), panel)).toBe(true);
    expect(canReadScoutingNote(note("coaches"), null)).toBe(false);
    expect(canReadWatchList({ ownerUserId: "usr_author", visibility: "private" }, coach)).toBe(
      false,
    );
    expect(canReadWatchList({ ownerUserId: "usr_author", visibility: "coaches" }, coach)).toBe(
      true,
    );
  });

  it("needs a contact to invite a prospect to a trial", () => {
    expect(checkTrialInvite({ contactEmail: null, birthYear: 2015 }, null, "2026-09-28")).toMatch(
      /email/,
    );
    expect(
      checkTrialInvite({ contactEmail: "p@x.ae", birthYear: 2015 }, "2026-09-01", "2026-09-28"),
    ).toMatch(/future/);
    expect(
      checkTrialInvite({ contactEmail: "p@x.ae", birthYear: 2015 }, "2026-10-04", "2026-09-28"),
    ).toBeNull();
  });
});

describe("awards", () => {
  const belt: Pick<
    AwardTemplate,
    "id" | "kind" | "levels" | "oncePerPeriod" | "active" | "sportKey" | "name"
  > = {
    id: "awt_belt",
    kind: "belt_grading",
    levels: ["White", "Yellow", "Orange", "Green"],
    oncePerPeriod: false,
    active: true,
    sportKey: "karate",
    name: "Belt grading",
  };

  it("moves progressions forward only", () => {
    const existing = [
      { templateId: "awt_belt" as const, level: "Yellow", period: null, revokedAt: null },
    ];
    expect(
      checkAwardIssue(belt, { level: "Yellow", period: null, athleteSports: ["karate"] }, existing),
    ).toMatch(/higher/);
    expect(
      checkAwardIssue(belt, { level: "Orange", period: null, athleteSports: ["karate"] }, existing),
    ).toBeNull();
    expect(
      checkAwardIssue(belt, { level: "Orange", period: null, athleteSports: ["football"] }, []),
    ).toMatch(/another sport/);
    expect(
      checkAwardIssue(belt, { level: "Black", period: null, athleteSports: ["karate"] }, []),
    ).toMatch(/isn't a level/);
  });

  it("allows one player of the month per period", () => {
    const potm = {
      ...belt,
      id: "awt_potm" as const,
      kind: "player_of_month" as const,
      levels: [],
      oncePerPeriod: true,
      sportKey: null,
    };
    const existing = [
      { templateId: "awt_potm" as const, level: null, period: "September 2026", revokedAt: null },
    ];
    expect(
      checkAwardIssue(potm, { level: null, period: "September 2026", athleteSports: [] }, existing),
    ).toMatch(/Already/);
    expect(
      checkAwardIssue(potm, { level: null, period: "October 2026", athleteSports: [] }, existing),
    ).toBeNull();
  });

  it("shares a minor's certificate only with consent, first name only", () => {
    const cert = buildCertificate({
      template: {
        name: "Player of the month",
        certificate: {
          title: "{award}",
          body: "Awarded to {name} for {period} at {academy}.",
          accent: "gold",
        },
      },
      award: {
        id: "awd_0001ab",
        level: null,
        period: "September 2026",
        issuedAt: "2026-09-28T00:00:00Z",
      },
      athlete: { firstName: "Adam", lastName: "Haddad" },
      academyName: "Elite Sports Academy",
      issuedOn: "28 Sep 2026",
    });
    expect(cert.body).toBe("Awarded to Adam Haddad for September 2026 at Elite Sports Academy.");
    expect(certificateShareDecision({ age: 9, guardianConsent: false }).allowed).toBe(false);
    const d = certificateShareDecision({ age: 9, guardianConsent: true });
    const shared = shareableCertificate(cert, { firstName: "Adam" }, d);
    expect(shared.recipientName).toBe("Adam");
    expect(shared.body).not.toContain("Haddad");
    expect(() =>
      shareableCertificate(
        cert,
        { firstName: "Adam" },
        certificateShareDecision({ age: 9, guardianConsent: false }),
      ),
    ).toThrow();
    expect(
      shareableCertificate(
        cert,
        { firstName: "Adam" },
        certificateShareDecision({ age: 19, guardianConsent: false }),
      ).recipientName,
    ).toBe("Adam Haddad");
  });
});
