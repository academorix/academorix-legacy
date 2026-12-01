import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "../routes";
import { ONBOARDING_ROUTES } from "../routes-onboarding";

describe("onboarding routes (row 12.14)", () => {
  it("analytics: GET /onboarding/analytics with the journey as the query", async () => {
    const funnel = { journey: "academy", runs: 2, steps: [] };
    const onboardingAnalytics = vi.fn(async () => funnel);
    const c = {
      enc: { onboarding: { onboardingAnalytics } },
      now: () => 0,
      tenancyChanged: () => undefined,
    } as unknown as RouteContext;
    const route = ONBOARDING_ROUTES.onboardingAnalytics!;
    expect(route.endpoint).toBe("GET /onboarding/analytics");
    expect(await route.impl(c)("academy")).toBe(funnel);
    expect(onboardingAnalytics).toHaveBeenCalledWith({ journey: "academy" });
  });
});
