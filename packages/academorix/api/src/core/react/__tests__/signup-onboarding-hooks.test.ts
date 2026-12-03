import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { onboardingKeys } from "../onboarding";
import { signupKeys } from "../signup";

/*
 * ACA-183: the sign-up, plan, readiness and billing hooks (signup.tsx) and the onboarding summary,
 * sample data, Connect, settings and invoicing entity hooks (onboarding.tsx) are generated.
 */

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated sign-up hooks", () => {
  const E = endpointSpecs.signup;

  it("the plan and readiness keys are the generated ones, so a cache write reaches the read", () => {
    expect(signupKeys.plan).toEqual(endpointKey(E.academyPlan, {}));
    expect(signupKeys.readiness).toEqual(endpointKey(E.readiness, {}));
    expect(endpointKey(E.academyPlan, {})[0]).toBe("academyPlan");
    expect(endpointKey(E.readiness, {})[0]).toBe("readiness");
  });

  it("going live and choosing a plan refresh every read, as before", () => {
    expect(invalidationKeys(E.goLive)).toEqual([[]]);
    expect(invalidationKeys(E.chooseAcademyPlan)).toEqual([[]]);
  });

  it("a subscription refreshes the plan and the billing view; a top-up the billing view", () => {
    expect(invalidationKeys(E.subscribeAcademyPlan)).toEqual(
      expect.arrayContaining([["academyBilling"], ["academyPlan"]]),
    );
    for (const w of [E.buyAiTopUp, E.buyVideoTopUp])
      expect(invalidationKeys(w)).toEqual([["academyBilling"]]);
  });

  it("the stacking read sits under the billing root, beside the billing view", () => {
    expect(endpointKey(E.academyAddOnStackingFor, {})[0]).toBe("academyBilling");
    expect(endpointKey(E.academyAddOnStackingFor, {})).not.toEqual(
      endpointKey(E.academyBilling, {}),
    );
  });

  it("the hand file keeps the account calls the server takes no key for, each with a reason", () => {
    const src = read("../signup.tsx");
    expect(src).toContain("Stays here, with its reason");
    for (const name of ["useRegisterAccount", "useVerifyAccount", "useSignupStatus"])
      expect(src).toContain(`export const ${name}`);
  });
});

describe("generated onboarding hooks", () => {
  const E = endpointSpecs.onboarding;

  it("the summary reads have their own root, apart from the runs", () => {
    expect(onboardingKeys.summary[0]).toBe("onboardingSummary");
    expect(onboardingKeys.sample[0]).toBe("onboardingSummary");
    expect(onboardingKeys.run("personal").slice(0, 2)).toEqual(["onboarding", "run"]);
    expect(invalidationKeys(E.startOnboardingRun)).toEqual([["onboardingSummary"]]);
    expect(invalidationKeys(E.loadOnboardingSample)).toEqual(
      expect.arrayContaining([["onboardingSummary"], ["admin"], ["notifications"]]),
    );
  });

  it("saving the position refreshes nothing: its resource has no read", () => {
    expect(invalidationKeys(E.saveOnboardingPosition)).toEqual([["onboardingPosition"]]);
  });

  it("the Connect, settings and entity reads keep the admin root", () => {
    for (const s of [E.connectStatus, E.connectPayouts, E.connectBalance, E.settingsValues])
      expect(endpointKey(s, {})[0]).toBe("admin");
    expect(invalidationKeys(E.completeConnectOAuth)).toEqual(
      expect.arrayContaining([["connect"], ["admin"], ["readiness"]]),
    );
  });

  it("the summary and the funnel retry a connectivity error twice, the sample polls while loading", () => {
    const gen = read("../../generated/hooks/onboarding.ts");
    expect(
      gen.match(/retry: \(count, error\) => count < 2 && isRetryableError\(error\)/g)?.length,
    ).toBe(2);
    expect(gen).toContain("onboardingSampleLoading(data) ? 3000 : false");
  });
});
