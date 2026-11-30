import { FLAG_CATALOGUE, layerFlags, planModules, type EffectiveFlags } from "@academorix/api";
import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import {
  composeMember,
  withDeadline,
  type AcademyProfileFull,
  type MemberSources,
  type PaymentAnswer,
  type PlanAnswer,
} from "../services/compose.service";

/* Properties 3 and 9; Requirements 2.3, 2.4, 2.6 — with fake owners (no network). */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

const tenantID = newPublicId("tenant");
const userID = newPublicId("user");
const profile: AcademyProfileFull = {
  id: tenantID,
  slug: "elite",
  name: "Elite",
  logoUrl: null,
  brandColor: "#0E7C66",
  defaultLocale: "ar",
  reportingCurrency: "AED",
  // Multi-sport carries every type-gated feature, so Property 3 is plan ∩ flags alone.
  businessType: "multi_sport",
  typeModulesAdded: [],
  theme: null,
  timezone: "Asia/Dubai",
};
const plan: PlanAnswer = {
  plan: "pro",
  status: "trialing",
  trialEndsAt: "2026-10-20T00:00:00.000Z",
  limits: { athletes: 200, branches: 2 },
  usage: { branches: 1 },
};
const pay: PaymentAnswer = {
  connect: "pending",
  currencies: ["AED"],
  methods: ["desk", "wallet"],
  prices: { display: "inclusive", entry: "net", rateBps: 500 },
};
const appearance = {
  mode: "dark",
  preset: "academy",
  textSize: "lg",
  updatedAt: "2026-10-01T10:00:00.000Z",
};

type Owner = "academyProfile" | "academyPlan" | "paymentConfig";
const SECTION_OF: Record<Owner, ("academy" | "modules" | "plan" | "payments" | "locale")[]> = {
  academyProfile: ["academy", "locale"],
  academyPlan: ["plan", "modules"],
  paymentConfig: ["payments"],
};

function sources(
  opts: {
    fail?: Owner[];
    hang?: Owner[];
    flags?: EffectiveFlags;
    plan?: Partial<PlanAnswer>;
    appearanceDown?: boolean;
    businessType?: string;
    added?: string[];
  } = {},
): MemberSources {
  const run = <T>(o: Owner, v: T): Promise<T> =>
    opts.hang?.includes(o)
      ? new Promise<T>(() => {})
      : opts.fail?.includes(o)
        ? Promise.reject(new Error("down"))
        : Promise.resolve(v);
  return {
    flags: async () =>
      opts.flags ?? { source: "store", values: layerFlags(FLAG_CATALOGUE, "production") },
    academyProfile: () =>
      run("academyProfile", {
        ...profile,
        businessType: opts.businessType ?? "multi_sport",
        typeModulesAdded: opts.added ?? [],
      }),
    academyPlan: () => run("academyPlan", { ...plan, ...opts.plan }),
    paymentConfig: () => run("paymentConfig", pay),
    appearance: () =>
      opts.appearanceDown ? Promise.reject(new Error("down")) : Promise.resolve(appearance),
    publishableKey: () => "pk_test_123",
  };
}

describe("Property 9: degradation is per section, never whole", () => {
  it("exactly the failed owners' sections are unavailable", async () => {
    const owners: Owner[] = ["academyProfile", "academyPlan", "paymentConfig"];
    for (let mask = 0; mask < 8; mask++) {
      const fail = owners.filter((_, i) => mask & (1 << i));
      const m = await composeMember({ tenantID, userID }, sources({ fail }));
      const down = new Set(fail.flatMap((o) => SECTION_OF[o]));
      for (const s of ["academy", "modules", "plan", "payments", "locale"] as const)
        expect([s, m[s]!.status]).toEqual([s, down.has(s) ? "unavailable" : "ok"]);
      expect(m.flags.status).toBe("ok");
      const publishableKeys = down.has("payments") ? [] : [m.payments.publishableKey];
      for (const key of publishableKeys) expect(key).toBe("pk_test_123");
    }
  });

  it("an owner that hangs is cut at the deadline and marked timeout", async () => {
    expect(await withDeadline(() => new Promise(() => {}), 20)).toEqual({
      ok: false,
      reason: "timeout",
    });
    expect(await withDeadline(async () => 1, 20)).toEqual({ ok: true, value: 1 });
  });

  it("the store being down still serves catalogue defaults, flagged (9.2)", async () => {
    const m = await composeMember(
      { tenantID, userID },
      sources({ flags: { source: "defaults", values: layerFlags(FLAG_CATALOGUE, "production") } }),
    );
    expect(m.flags).toMatchObject({ status: "ok", source: "defaults" });
  });
});

describe("appearance (spec 043, S.83)", () => {
  it("carries identity's Appearance Preference, with or without an academy", async () => {
    expect((await composeMember({ tenantID, userID }, sources())).appearance).toEqual(appearance);
    expect((await composeMember({ tenantID: null, userID }, sources())).appearance).toEqual(
      appearance,
    );
  });

  it("is null when identity does not answer, and nothing else degrades", async () => {
    const m = await composeMember({ tenantID, userID }, sources({ appearanceDown: true }));
    expect(m.appearance).toBeNull();
    expect(m.academy?.status).toBe("ok");
  });
});

describe("Property 3: modules = plan ∩ flags", () => {
  it("holds for random flag maps", async () => {
    const r = rng(9);
    for (let i = 0; i < 50; i++) {
      const values = layerFlags(FLAG_CATALOGUE, "production");
      for (const k of Object.keys(values))
        if (r() < 0.5) values[k as keyof typeof values] = !values[k as keyof typeof values];
      const m = await composeMember(
        { tenantID, userID },
        sources({ flags: { source: "store", values } }),
      );
      const allowed = planModules("pro");
      expect(m.modules.enabled).toEqual(
        allowed.filter((k) => values[k as keyof typeof values] === true),
      );
      expect(m.plan.modules).toEqual(allowed);
    }
  });

  it("capabilities follow the same rule (academyBranding on every plan today)", async () => {
    const m = await composeMember({ tenantID, userID }, sources());
    expect(m.plan.capabilities).toContain("academyBranding");
    expect(m.modules.capabilities).toContain("academyBranding");
  });
});

describe("business type narrows modules (decision D-1, row 2.49)", () => {
  const allOn = { source: "store" as const, values: layerFlags(FLAG_CATALOGUE, "development") };

  it("a gym gets no competition, goals or medical; the plan section still lists them", async () => {
    const m = await composeMember(
      { tenantID, userID },
      sources({ businessType: "gym", flags: allOn }),
    );
    for (const k of ["competition", "goals", "medical", "medicalRecords"])
      expect(m.modules.enabled).not.toContain(k);
    expect(m.modules.enabled).toContain("frontDesk");
    expect(m.modules.enabled).toContain("schedule");
    expect(m.plan.modules).toContain("competition");
  });

  it("no type hides safeguarding or raising a concern (CTO ruling 2, ACA-2583)", async () => {
    for (const businessType of ["gym", "sports_center", "club", "academy"]) {
      const m = await composeMember({ tenantID, userID }, sources({ businessType, flags: allOn }));
      expect([businessType, m.modules.enabled.includes("safeguarding")]).toEqual([
        businessType,
        true,
      ]);
      expect([businessType, m.modules.enabled.includes("raiseConcern")]).toEqual([
        businessType,
        true,
      ]);
    }
  });

  it("a module an operator added to the type (tenancy's list) wins over the type", async () => {
    const m = await composeMember(
      { tenantID, userID },
      sources({ businessType: "gym", flags: allOn, added: ["competition", "medical"] }),
    );
    expect(m.modules.enabled).toContain("competition");
    expect(m.modules.enabled).toContain("medical");
    expect(m.modules.enabled).not.toContain("medicalRecords");
  });

  it("tenancy down: no type known, so the plan alone decides", async () => {
    const m = await composeMember(
      { tenantID, userID },
      sources({ businessType: "gym", flags: allOn, fail: ["academyProfile"] }),
    );
    expect(m.modules.enabled).toContain("competition");
  });
});

describe("member payload shape", () => {
  it("carries branding, plan, payments, locale and an honest onboarding section (2.1)", async () => {
    const m = await composeMember({ tenantID, userID }, sources());
    expect(m.academy).toMatchObject({ status: "ok", id: tenantID, branding: { slug: "elite" } });
    expect(m.plan).toMatchObject({ plan: "pro", planStatus: "trialing", readOnly: false });
    expect(m.payments).toMatchObject({
      connect: "pending",
      currencies: ["AED"],
      methods: ["desk", "wallet"],
      prices: { display: "inclusive", entry: "net", rateBps: 500 },
    });
    expect(m.locale).toMatchObject({ status: "ok", default: "ar", supported: ["en", "ar", "ru"] });
    expect(m.onboarding).toMatchObject({ status: "unavailable", reason: "not_provided" });
  });

  it("carries the academy's zone, currency, theme and the member's appearance (S.32, S.48)", async () => {
    const theme = {
      logo: { light: "fil_abcdef12", dark: null },
      primary: null,
      accent: null,
      radius: "md",
      fontId: null,
      defaultMode: "dark",
      allowUserMode: true,
    };
    const appearanceInner = { mode: "light", preset: "academy", textSize: "md", updatedAt: "x" };
    const m = await composeMember(
      { tenantID, userID },
      {
        ...sources(),
        academyProfile: async () => ({ ...profile, theme }),
        appearance: async () => appearanceInner,
      },
    );
    expect(m.academy).toMatchObject({ timezone: "Asia/Dubai", currency: "AED", theme });
    // The theme's logo wins over the legacy column (the logo URL path fix).
    expect(m.academy?.branding?.logo).toEqual({ light: "fil_abcdef12", dark: null });
    expect(m.appearance).toEqual(appearanceInner);
  });

  it("an identity failure leaves appearance null, the academy sections untouched", async () => {
    const m = await composeMember(
      { tenantID, userID },
      { ...sources(), appearance: () => Promise.reject(new Error("down")) },
    );
    expect(m.appearance).toBeNull();
    expect(m.academy?.status).toBe("ok");
  });

  it("no active academy: user-level parts and academy: null (2.3)", async () => {
    const m = await composeMember({ tenantID: null, userID }, sources());
    expect(m.academy).toBeNull();
    expect(m.flags.status).toBe("ok");
    expect(m.locale).toMatchObject({ status: "ok", default: "en" });
    expect(m.modules).toMatchObject({ status: "unavailable", reason: "no_academy", enabled: [] });
  });

  it("a read-only plan says readOnly with the trial end (2.4)", async () => {
    const m = await composeMember(
      { tenantID, userID },
      sources({ plan: { status: "read_only", trialEndsAt: "2026-09-01T00:00:00.000Z" } }),
    );
    expect(m.plan).toMatchObject({
      readOnly: true,
      planStatus: "read_only",
      trialEndsAt: "2026-09-01T00:00:00.000Z",
    });
  });
});
