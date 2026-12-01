import { describe, expect, it } from "vitest";

import {
  ACADEMY_PLANS,
  TRIAL_DAYS,
  TRIAL_PLAN,
  academyPlanAnnualMonthlyPrice,
  aiCreditAllowance,
  academyPlanLimits,
  academyPlanMonthlyPrice,
  academyPlanPeriodPriceMinor,
  effectivePlanStatus,
  isAcademyPlanId,
  isPlanUpgrade,
  isSelfServePlan,
  planLimitFailure,
  planStatusForSubscription,
  trialDay,
  trialDaysLeft,
  trialEndsAt,
} from "../../billing/academy-plans";
import {
  normalizeWorkspaceSlug,
  RESERVED_WORKSPACE_SLUGS,
  suggestWorkspaceSlug,
  validateAcademySignup,
  workspaceSlugProblem,
} from "../signup";

describe("workspace slugs", () => {
  it("accepts lowercase letters, digits and single hyphens", () => {
    expect(workspaceSlugProblem("al-noor-fc")).toBeNull();
    expect(workspaceSlugProblem("ace2")).toBeNull();
    expect(workspaceSlugProblem("a".repeat(32))).toBeNull();
  });

  it("rejects bad formats", () => {
    for (const s of [
      "ab",
      "abc",
      "Elite",
      "-elite",
      "elite-",
      "el--ite",
      "9ers",
      "el ite",
      "é-lite",
    ])
      expect(workspaceSlugProblem(s)).toBe("invalid");
    expect(workspaceSlugProblem("a".repeat(33))).toBe("invalid");
  });

  it("blocks reserved words", () => {
    for (const s of ["admin", "api", "app", "www", "academorix", "sign-in", "ops", "tenants"])
      expect(workspaceSlugProblem(s)).toBe("reserved");
    expect(workspaceSlugProblem("kouta-sandbox")).toBe("reserved");
  });

  it("no academy can take the academy-website apex labels (ADR-0021 §4)", () => {
    // Academy sites are `<slug>.academorix.site` (ACA-2095); `sites` and `sites-staging` are the
    // former apexes under academorix.com (their hosts still redirect), and `www` stays ours on
    // every apex: no academy can take any of them.
    for (const s of ["sites", "sites-staging", "www"]) {
      expect(RESERVED_WORKSPACE_SLUGS.has(s)).toBe(true);
      expect(workspaceSlugProblem(s)).toBe("reserved");
    }
  });

  it("no academy can take a staging academy-site label `<slug>-sites-staging` (ACA-2171)", () => {
    // `<slug>-sites-staging.academorix.com` is a staging academy website: never a production host.
    for (const s of ["falcons-sites-staging", "al-noor-fc-sites-staging", "Oryx-Sites-Staging"])
      expect(workspaceSlugProblem(normalizeWorkspaceSlug(s))).toBe("reserved");
    expect(workspaceSlugProblem("sites-staging-fc")).toBe(null);
  });

  it("no academy can take the mail, preview, staging or build hosts (ACA-952)", () => {
    for (const s of ["send", "bounce", "preview", "staging", "turbo"]) {
      expect(RESERVED_WORKSPACE_SLUGS.has(s)).toBe(true);
      expect(workspaceSlugProblem(s)).toBe("reserved");
    }
    expect(workspaceSlugProblem("send-fc")).toBe(null);
  });

  it("no academy can take the internal hosts 360, pitch, design, brand and hub", () => {
    // Internal sites behind Access on academorix.online (F45: never a host that may sign in).
    for (const s of ["360", "pitch", "PITCH", "design", "brand", "hub", "oversight-demo"]) {
      const slug = normalizeWorkspaceSlug(s);
      expect(RESERVED_WORKSPACE_SLUGS.has(slug)).toBe(true);
      expect(workspaceSlugProblem(slug)).toBe("reserved");
    }
    expect(workspaceSlugProblem("pitch-fc")).toBe(null);
  });

  it("keeps our own hosts: nobody can take the download or media host as a workspace", () => {
    // downloads.academorix.com serves the desktop installers and the updater's feed.
    // investors.academorix.com is the investor site, kept out of the edge (apps/academorix/docs/src/internal/runbooks/edge.md).
    for (const s of ["downloads", "download", "media", "investors"])
      expect(workspaceSlugProblem(s)).toBe("reserved");
    expect(workspaceSlugProblem("downloads-fc")).toBe(null);
  });

  it("no academy can take the developer portal, developers or hub host", () => {
    // docs. and help. were already ours; developers., developer. and hub. are hosts of the domain map.
    for (const s of ["docs", "help", "developers", "developer", "hub"])
      expect(workspaceSlugProblem(s)).toBe("reserved");
    expect(workspaceSlugProblem("developers-fc")).toBe(null);
    expect(workspaceSlugProblem("hubs-fc")).toBe(null);
  });

  it("suggests a slug from a name", () => {
    expect(suggestWorkspaceSlug("Al Noor FC")).toBe("al-noor-fc");
    expect(suggestWorkspaceSlug("  Élite Sports!! ")).toBe("elite-sports");
    expect(suggestWorkspaceSlug("7 Stars")).toBe("academy-7-stars");
    expect(suggestWorkspaceSlug("أكاديمية")).toBe("");
  });

  it("validates the academy step", () => {
    expect(
      validateAcademySignup({
        name: "Al Noor",
        sports: ["football"],
        country: "AE",
        language: "ar",
        slug: "al-noor",
      }),
    ).toEqual([]);
    const errors = validateAcademySignup({
      name: "",
      sports: [],
      country: "US",
      language: "fr",
      slug: "admin",
    });
    expect(errors.map((e) => e.field)).toEqual(["name", "sports", "country", "language", "slug"]);
  });
});

describe("academy plan limits", () => {
  it("there is no Free plan; prices are integer fils", () => {
    expect(isAcademyPlanId("free")).toBe(false);
    expect(academyPlanMonthlyPrice("starter")).toEqual({ amountMinor: 24_900, currency: "AED" });
    expect(academyPlanMonthlyPrice("pro").amountMinor).toBe(44_900);
    expect(academyPlanMonthlyPrice("business").amountMinor).toBe(109_900);
    expect(academyPlanMonthlyPrice("enterprise").amountMinor).toBe(329_900);
    expect(ACADEMY_PLANS.enterprise.priceFrom).toBe(true);
    expect(academyPlanAnnualMonthlyPrice("starter").amountMinor).toBe(20_700);
    expect(isSelfServePlan("enterprise")).toBe(false);
  });

  it("paid athlete allowances are billed, never blocked; branches still are", () => {
    expect(planLimitFailure("starter", "athletes", 500)).toBeNull();
    expect(planLimitFailure("pro", "branches", 2)).toMatch(/Pro plan includes 2 branches/);
    expect(planLimitFailure("enterprise", "branches", 99)).toBeNull();
  });

  it("a trial runs on Pro limits and stops at the athlete allowance", () => {
    expect(planLimitFailure(TRIAL_PLAN, "athletes", 199, 1, "trialing")).toBeNull();
    expect(planLimitFailure(TRIAL_PLAN, "athletes", 200, 1, "trialing")).toMatch(
      /The free trial includes 200 athletes\. Choose a plan/,
    );
    expect(planLimitFailure(TRIAL_PLAN, "branches", 2, 1, "trialing")).not.toBeNull();
  });

  it("an unknown plan gets the trial's Pro limits", () => {
    expect(academyPlanLimits("mystery")).toEqual(ACADEMY_PLANS.pro.limits);
  });
});

describe("trial clock", () => {
  const start = new Date("2026-10-03T08:00:00Z");
  const end = trialEndsAt(start);

  it("lasts 15 days", () => {
    expect(TRIAL_DAYS).toBe(15);
    expect(end.toISOString()).toBe("2026-10-18T08:00:00.000Z");
    expect(trialDaysLeft(end, start)).toBe(15);
    expect(trialDay(start, new Date("2026-10-12T09:00:00Z"))).toBe(10);
  });

  it("turns read-only once the end passes, whatever is stored", () => {
    expect(effectivePlanStatus("trialing", end, new Date(end.getTime() - 1))).toBe("trialing");
    expect(effectivePlanStatus("trialing", end, end)).toBe("read_only");
    expect(effectivePlanStatus("active", end, new Date(end.getTime() + 1e9))).toBe("active");
    expect(trialDaysLeft(end, new Date(end.getTime() + 1))).toBe(0);
  });
});

describe("subscription billing", () => {
  it("prices a period: a month, or twelve annual months (ten charged)", () => {
    expect(academyPlanPeriodPriceMinor("starter", "month")).toBe(24_900);
    expect(academyPlanPeriodPriceMinor("starter", "year")).toBe(248_400);
  });

  it("an upgrade costs more per month; a move to yearly on the same plan is not one", () => {
    expect(
      isPlanUpgrade({ plan: "starter", interval: "month" }, { plan: "pro", interval: "month" }),
    ).toBe(true);
    expect(
      isPlanUpgrade({ plan: "business", interval: "month" }, { plan: "pro", interval: "year" }),
    ).toBe(false);
    expect(
      isPlanUpgrade({ plan: "pro", interval: "month" }, { plan: "pro", interval: "year" }),
    ).toBe(false);
  });

  it("maps Stripe's dunning states to the academy's status", () => {
    expect(planStatusForSubscription("active")).toBe("active");
    expect(planStatusForSubscription("trialing")).toBe("active");
    expect(planStatusForSubscription("past_due")).toBeNull();
    expect(planStatusForSubscription("incomplete")).toBeNull();
    for (const s of ["unpaid", "canceled", "incomplete_expired", "paused"])
      expect(planStatusForSubscription(s)).toBe("read_only");
  });
});

describe("aiCreditAllowance (row 20.32)", () => {
  it("grows with the plan and is unlimited on Enterprise", () => {
    const [s, p, b] = (["starter", "pro", "business"] as const).map(aiCreditAllowance);
    expect(s).toBeLessThan(p!);
    expect(p).toBeLessThan(b!);
    expect(aiCreditAllowance("enterprise")).toBeNull();
  });

  it("gives a trial or unknown plan the trial plan's allowance", () => {
    expect(aiCreditAllowance(null)).toBe(ACADEMY_PLANS[TRIAL_PLAN].aiCreditsPerMonth);
    expect(aiCreditAllowance("nope")).toBe(ACADEMY_PLANS[TRIAL_PLAN].aiCreditsPerMonth);
  });
});
