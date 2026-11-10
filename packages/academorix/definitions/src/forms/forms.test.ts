import { FORM_ERROR, zodIssuesToFieldErrors } from "@academorix/forms";
import { describe, expect, it } from "vitest";

import {
  betaSchema,
  branchForm,
  DEMO_EMPTY,
  demoSchema,
  DPA_EMPTY,
  dpaSchema,
  pickupPersonForm,
  toPickupDraft,
  WAITLIST_EMPTY,
  waitlistSchema,
  type BranchFormValues,
  type PickupPersonValues,
} from "./index";

describe("landing schemas (shared with the route handlers)", () => {
  it("beta: platforms are ios / android only, at least one", () => {
    const base = { name: "Reem", email: "reem@example.com", role: "parent", consent: true };
    expect(betaSchema.safeParse({ ...base, platforms: ["ios", "android"] }).success).toBe(true);
    const none = zodIssuesToFieldErrors(
      betaSchema.safeParse({ ...base, platforms: [] }).error!.issues,
    );
    expect(none).toEqual({ platforms: "Choose iPhone, Android or both." });
    expect(betaSchema.safeParse({ ...base, platforms: ["windows"] }).success).toBe(false);
  });

  it("waitlist: the landing's messages, trimmed output", () => {
    expect(waitlistSchema.safeParse(WAITLIST_EMPTY).success).toBe(false);
    const e = zodIssuesToFieldErrors(waitlistSchema.safeParse(WAITLIST_EMPTY).error!.issues);
    expect(e).toEqual({
      name: "Enter your name.",
      email: "Enter a work email, like name@academy.com.",
      role: "Choose your role.",
      assistants: "Choose at least one assistant.",
      consent: "We need your permission to email you about the waitlist.",
    });
    const ok = waitlistSchema.parse({
      name: "  Reem  ",
      email: " reem@elite.academy ",
      role: "owner",
      assistants: ["coach"],
      consent: true,
    });
    expect(ok.name).toBe("Reem");
    expect(ok.email).toBe("reem@elite.academy");
  });

  it("demo: optional phone is empty or valid; role/size/country are closed lists", () => {
    const e = zodIssuesToFieldErrors(
      demoSchema.safeParse({ ...DEMO_EMPTY, phone: "abc" }).error!.issues,
    );
    expect(e).toMatchObject({
      name: "Enter your full name.",
      phone: "Enter a phone number with digits only, or leave it empty.",
      academy: "Enter your academy's name.",
      role: "Choose your role.",
      size: "Choose the closest size.",
      country: "Choose a country.",
      sports: "Choose at least one sport.",
      consent: "We need your permission to contact you about the demo.",
    });
    const valid = {
      ...DEMO_EMPTY,
      name: "Reem Haddad",
      email: "reem@elite.academy",
      academy: "Elite",
      role: "owner",
      size: "50-150",
      country: "Bahrain",
      sports: ["football"],
      consent: true,
    };
    expect(demoSchema.safeParse(valid).success).toBe(true);
    expect(demoSchema.safeParse({ ...valid, role: "ceo" }).success).toBe(false);
  });

  it("dpa", () => {
    const e = zodIssuesToFieldErrors(dpaSchema.safeParse(DPA_EMPTY).error!.issues);
    expect(e).toEqual({
      name: "Enter your full name.",
      email: "Enter a work email, like name@academy.com.",
      organisation: "Enter your organisation's name.",
      country: "Choose a country.",
      consent: "We need your permission to email you the DPA.",
    });
  });
});

describe("ported: console New branch", () => {
  const ctx = {
    organizations: [
      { organization: { scopeId: "scp_org1", name: "Elite Sports" } },
      { organization: { scopeId: "scp_org2", name: "Elite Aquatics" } },
    ],
    regions: [{ id: "rgn_bh", name: "Bahrain", currency: "BHD" }],
  };
  const empty: BranchFormValues = {
    name: "",
    organizationScopeId: "",
    city: "",
    address: "",
    regionId: "",
    sports: [],
    capacity: null,
    facilities: "",
  };

  it("per-step errors carry the console's messages", () => {
    expect(branchForm.validateStep("details", empty, ctx)).toEqual({
      name: "Enter name.",
      organizationScopeId: "Enter organization.",
      city: "Enter city.",
    });
    expect(branchForm.validateStep("region", empty, ctx)).toEqual({ regionId: "Enter region." });
    expect(branchForm.validateStep("sports", { ...empty, capacity: 0 }, ctx)).toEqual({
      sports: "Enter sports offered.",
      capacity: "Must be at least 1.",
    });
  });

  it("a hidden organization (one node) is not validated", () => {
    const one = { ...ctx, organizations: ctx.organizations.slice(0, 1) };
    expect(branchForm.validateStep("details", { ...empty, name: "A", city: "B" }, one)).toEqual({});
    expect(branchForm.stepFields("details", one, empty).map((f) => f.name)).toEqual([
      "name",
      "city",
      "address",
    ]);
  });

  it("field options come from the loaded structure", () => {
    const region = branchForm.stepFields("region", ctx, empty)[0]!;
    expect(region.kind === "select" && region.options).toEqual([
      { id: "rgn_bh", label: "Bahrain (BHD)" },
    ]);
  });
});

describe("ported: mobile pickup person", () => {
  const ctx = {
    relationshipLabel: (r: string) => r,
    weekdays: [
      { day: 1 as const, short: "Mon" },
      { day: 0 as const, short: "Sun" },
    ],
  };
  const base: PickupPersonValues = {
    name: "  Yusuf Haddad ",
    relationship: "grandparent",
    phone: " ",
    validFrom: "2026-09-28",
    validUntil: "",
    anyDay: true,
    days: [],
  };

  it("builds the same draft the sheet sent (trimmed, empty → null, any day → null)", () => {
    expect(toPickupDraft(base)).toEqual({
      name: "Yusuf Haddad",
      relationship: "grandparent",
      phone: null,
      validFrom: "2026-09-28",
      validUntil: null,
      days: null,
    });
    expect(toPickupDraft({ ...base, anyDay: false, days: ["1", "0"] }).days).toEqual([1, 0]);
  });

  it("reports the domain rule as ONE form-level message", () => {
    expect(pickupPersonForm.validate({ ...base, anyDay: false, days: [] }, ctx)).toEqual({
      [FORM_ERROR]: "Pick at least one day, or allow any day",
    });
    expect(pickupPersonForm.validate({ ...base, name: "Y" }, ctx)).toEqual({
      [FORM_ERROR]: "Enter the person's full name",
    });
    expect(pickupPersonForm.validate({ ...base, validUntil: "2026-01-01" }, ctx)).toEqual({
      [FORM_ERROR]: "The end date must be after the start date",
    });
    expect(pickupPersonForm.validate({ ...base, phone: "12" }, ctx)).toEqual({
      [FORM_ERROR]: "Enter a valid phone number",
    });
    expect(pickupPersonForm.validate(base, ctx)).toEqual({});
  });

  it("the day chips are hidden while any day is on", () => {
    const names = (v: PickupPersonValues) =>
      pickupPersonForm.stepFields("", ctx, v).map((f) => f.name);
    expect(names(base)).not.toContain("days");
    expect(names({ ...base, anyDay: false })).toContain("days");
  });
});
