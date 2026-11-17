import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import { onboardingKeys } from "./onboarding";
import { supportKeys } from "./support";
import { themingKeys } from "./theming";

/*
 * F15h (C9 and C10): support, theming and onboarding come partly from the generator. This pins what the
 * screens rely on: each generated read sits under the key prefix the hand-written code still refreshes, the
 * writes refresh what they refreshed before (or more, never less), the audited academy payments read stays
 * out of the "support" root, and the theme keys are the generated ones (a cache write and the read meet on
 * one key). The hand-written hooks keep their keys.
 */

const roots = (spec: Parameters<typeof invalidationKeys>[0]) =>
  invalidationKeys(spec).map((k) => k[0]);
const startsWith = (key: readonly unknown[], prefix: readonly unknown[]) =>
  prefix.every((part, i) => key[i] === part);

describe("support", () => {
  const S = endpointSpecs.support;

  it("every generated read sits under the prefix a write refreshes", () => {
    const pairs = [
      [S.supportGrants, supportKeys.grants],
      [S.operatorLeads, supportKeys.operatorLeads],
      [S.operatorFlags, supportKeys.operatorFlags],
      [S.operatorAnnouncement, supportKeys.operatorAnnouncement],
      [S.operatorHealth, supportKeys.operatorHealth],
      [S.operatorTenantsQuery, supportKeys.operatorTenants],
      [S.operatorSubscriptionsQuery, supportKeys.operatorSubscriptions],
      [S.operatorGrowthQuery, supportKeys.operatorGrowth],
      [S.operatorPaymentsQuery, supportKeys.operatorPayments],
      [S.operatorGrantsQuery, supportKeys.operatorGrants],
    ] as const;
    for (const [spec, prefix] of pairs) {
      expect(startsWith(endpointKey(spec), prefix)).toBe(true);
      expect(endpointKey(spec)[0]).toBe("support");
    }
  });

  it("the health history stays under the health read's prefix", () => {
    expect(startsWith(supportKeys.operatorHealthHistory(7), supportKeys.operatorHealth)).toBe(true);
  });

  it("the audited academy payments read is not refreshed by a support write", () => {
    expect(supportKeys.operatorTenantPayments("t1")[0]).not.toBe("support");
    for (const w of [S.createSupportTicket, S.setGlobalFlag, S.setAnnouncement, S.setUserFlag]) {
      expect(roots(w)).not.toContain(supportKeys.operatorTenantPayments("t1")[0]);
    }
  });

  it("the writes refresh the support root, and the operator writes the operator trail too", () => {
    for (const w of [
      S.createSupportTicket,
      S.postSupportTicketMessage,
      S.resolveCountryReview,
      S.setGlobalFlag,
      S.setAnnouncement,
      S.setUserFlag,
    ]) {
      expect(roots(w)).toContain("support");
      expect(w.idempotent).toBe(true);
    }
    for (const w of [S.setGlobalFlag, S.setAnnouncement, S.setUserFlag]) {
      expect(roots(w)).toContain("opsTrail");
    }
  });
});

describe("theming", () => {
  const T = endpointSpecs.theming;

  it("the cache keys are the generated read keys", () => {
    expect(themingKeys.tenant).toEqual(endpointKey(T.tenantTheme));
    expect(themingKeys.appearance).toEqual(endpointKey(T.myAppearance));
    expect(themingKeys.draft).toEqual(endpointKey(T.themeDraft));
  });

  it("all three stay under the theming root, and the draft differs from the live theme", () => {
    for (const k of [themingKeys.tenant, themingKeys.appearance, themingKeys.draft])
      expect(k[0]).toBe("theming");
    expect(themingKeys.draft).not.toEqual(themingKeys.tenant);
  });
});

describe("onboarding", () => {
  const O = endpointSpecs.onboarding;

  it("the fees step reads keep their place under the admin root", () => {
    for (const spec of [O.connectStatus, O.connectPayouts, O.connectBalance, O.businessEntities])
      expect(endpointKey(spec)[0]).toBe("admin");
  });

  it("the invoicing entity writes refresh the admin reads", () => {
    for (const w of [O.createBusinessEntity, O.updateBusinessEntity]) {
      expect(roots(w)).toContain("admin");
      expect(w.idempotent).toBe(true);
    }
  });

  it("the journey keys stay hand-written", () => {
    expect(onboardingKeys.summary).toEqual(["onboarding", "summary"]);
    expect(onboardingKeys.sample).toEqual(["onboarding", "sample"]);
  });
});
