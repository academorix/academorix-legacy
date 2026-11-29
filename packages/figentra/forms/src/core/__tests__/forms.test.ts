import { z } from "zod";
import { describe, expect, it } from "vitest";

import {
  betaSchema,
  branchForm,
  CONTACT_EMPTY,
  contactSchema,
  DEMO_EMPTY,
  demoSchema,
  DPA_EMPTY,
  dpaSchema,
  ENTERPRISE_EMPTY,
  enterpriseSchema,
  newsletterSchema,
  pickupPersonForm,
  toPickupDraft,
  WAITLIST_EMPTY,
  waitlistSchema,
  type BranchFormValues,
  type PickupPersonValues,
} from "../../schemas";
import { defineForm } from "../define-form";
import {
  errorsUnder,
  FORM_ERROR,
  serverErrorToFieldErrors,
  zodIssuesToFieldErrors,
} from "../errors";
import { fromMinorUnits, toMinorUnits } from "../money";
import { applyServerErrors, errorAt, formResolver, toRhfErrors } from "../resolver";

// A registration-shaped form: nested guardians, the path shape ApiError.details uses.
const registration = defineForm({
  id: "test.registration",
  schema: z.object({
    firstName: z.string().min(1, "Enter a first name."),
    guardians: z
      .array(
        z.object({
          name: z.string().min(1, "Enter the guardian's name."),
          email: z.email("A valid email is required"),
        }),
      )
      .min(1, "Add a guardian."),
    photoRef: z.string().nullable(),
    feeMinor: z.number().int().min(0),
  }),
  steps: [
    { id: "athlete", title: "Athlete", fields: ["firstName", "photoRef"] },
    { id: "guardians", title: "Guardians", fields: ["guardians"] },
    { id: "fees", title: "Fees", fields: ["feeMinor"] },
  ],
  fields: [
    { name: "firstName", label: "First name", kind: "text", required: true },
    { name: "photoRef", label: "Photo", kind: "file-ref" },
    { name: "guardians", label: "Guardians", kind: "text" },
    { name: "feeMinor", label: "Fee", kind: "money", currency: "BHD" },
  ],
});

const good = {
  firstName: "Adam",
  guardians: [{ name: "Reem", email: "reem@example.com" }],
  photoRef: null,
  feeMinor: 12_500,
};

describe("zod → field errors", () => {
  it("maps nested issue paths to dot paths (guardians.0.email)", () => {
    const e = registration.validate({ ...good, guardians: [{ name: "", email: "nope" }] });
    expect(e).toEqual({
      "guardians.0.name": "Enter the guardian's name.",
      "guardians.0.email": "A valid email is required",
    });
    expect(errorsUnder(e, "guardians.0")).toEqual({
      name: "Enter the guardian's name.",
      email: "A valid email is required",
    });
  });

  it("keeps the first message per path and maps an empty path to the form", () => {
    const e = zodIssuesToFieldErrors([
      { code: "custom", path: ["a"], message: "first", input: 1 },
      { code: "custom", path: ["a"], message: "second", input: 1 },
      { code: "custom", path: [], message: "whole form", input: 1 },
    ]);
    expect(e).toEqual({ a: "first", [FORM_ERROR]: "whole form" });
  });

  it("validateStep only reports the step's own fields; stepOf finds a nested path's step", () => {
    const bad = { ...good, firstName: "", guardians: [{ name: "", email: "x" }] };
    expect(registration.validateStep("athlete", bad)).toEqual({ firstName: "Enter a first name." });
    expect(Object.keys(registration.validateStep("guardians", bad))).toEqual([
      "guardians.0.name",
      "guardians.0.email",
    ]);
    expect(registration.validateStep("fees", bad)).toEqual({});
    expect(registration.stepOf("guardians.0.email")).toBe("guardians");
    expect(registration.stepOf("nope")).toBeUndefined();
  });

  it("parse returns typed output or the error map", () => {
    expect(registration.parse(good)).toEqual({ ok: true, data: good });
    const r = registration.parse({ ...good, guardians: [] });
    expect(r).toEqual({ ok: false, errors: { guardians: "Add a guardian." } });
  });
});

describe("server ApiError.details → field errors", () => {
  const apiError = {
    code: "invalid_argument",
    message: "Check the highlighted fields",
    details: [
      { field: "guardians.0.email", message: "A valid email is required" },
      { field: "guardians.1.name", message: "Enter the guardian's name." },
      { field: "internalFlag", message: "Not a field this form has" },
    ],
  };

  it("keeps known paths as they are and folds unknown ones into the form message", () => {
    expect(registration.serverErrors(apiError)).toEqual({
      "guardians.0.email": "A valid email is required",
      "guardians.1.name": "Enter the guardian's name.",
      [FORM_ERROR]: "Not a field this form has",
    });
  });

  it("an error without details becomes the form message; junk is ignored", () => {
    expect(serverErrorToFieldErrors({ message: "Branch name taken" })).toEqual({
      [FORM_ERROR]: "Branch name taken",
    });
    expect(serverErrorToFieldErrors(null)).toEqual({});
    expect(serverErrorToFieldErrors({ details: [{ nope: 1 }] })).toEqual({});
  });

  it("applyServerErrors puts each on react-hook-form (root.server for the rest)", () => {
    const calls: [string, string][] = [];
    const first = applyServerErrors(
      (name, e) => calls.push([name as string, e.message ?? ""]),
      registration.serverErrors(apiError),
    );
    expect(first).toBe("guardians.0.email");
    expect(calls).toEqual([
      ["guardians.0.email", "A valid email is required"],
      ["guardians.1.name", "Enter the guardian's name."],
      ["root.server", "Not a field this form has"],
    ]);
  });
});

describe("react-hook-form resolver", () => {
  it("nests errors the way react-hook-form reads them", async () => {
    const resolve = formResolver(registration, undefined);
    const r = await resolve({ ...good, guardians: [{ name: "", email: "x" }] }, undefined, {
      fields: {},
      shouldUseNativeValidation: false,
    });
    expect(r.values).toEqual({});
    expect(errorAt(r.errors, "guardians.0.email")).toBe("A valid email is required");
    const ok = await resolve(good, undefined, { fields: {}, shouldUseNativeValidation: false });
    expect(ok).toEqual({ values: good, errors: {} });
  });

  it("maps the form-level error to root", () => {
    expect(toRhfErrors({ [FORM_ERROR]: "Pick at least one day" })).toEqual({
      root: { type: "validate", message: "Pick at least one day" },
    });
    expect(errorAt(toRhfErrors({ [FORM_ERROR]: "x" }), FORM_ERROR)).toBe("x");
  });
});

describe("money", () => {
  it("stores integer minor units for 2- and 3-decimal currencies", () => {
    expect(toMinorUnits(12.5, "AED")).toBe(1250);
    expect(toMinorUnits(12.5, "BHD")).toBe(12_500);
    expect(toMinorUnits(0.1 + 0.2, "AED")).toBe(30);
    expect(fromMinorUnits(12_500, "BHD")).toBe(12.5);
  });
});

describe("landing schemas (shared with the route handlers)", () => {
  it("beta: platforms are the four apps only, at least one", () => {
    const base = { name: "Reem", email: "reem@example.com", role: "parent", consent: true };
    expect(betaSchema.safeParse({ ...base, platforms: ["ios", "android"] }).success).toBe(true);
    const none = zodIssuesToFieldErrors(
      betaSchema.safeParse({ ...base, platforms: [] }).error!.issues,
    );
    expect(none).toEqual({ platforms: "Choose at least one device." });
    expect(betaSchema.safeParse({ ...base, platforms: ["mac", "windows"] }).success).toBe(true);
    expect(betaSchema.safeParse({ ...base, platforms: ["linux"] }).success).toBe(false);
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

  it("demo: the preferred time is optional and the marketing opt-in is off unless ticked (ACA-2153)", () => {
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
    const plain = demoSchema.parse(valid);
    expect(plain.marketing).toBe(false);
    expect(plain.time).toBeUndefined();
    const { marketing: _m, time: _t, ...without } = valid;
    expect(demoSchema.parse(without).marketing).toBe(false);
    const chosen = demoSchema.parse({ ...valid, time: "evening", marketing: true });
    expect(chosen.time).toBe("evening");
    expect(chosen.marketing).toBe(true);
    expect(demoSchema.safeParse({ ...valid, time: "midnight" }).success).toBe(false);
    expect(demoSchema.safeParse({ ...valid, marketing: "yes" }).success).toBe(false);
  });

  it("enterprise: role and academies are closed lists; the message is optional", () => {
    const e = zodIssuesToFieldErrors(enterpriseSchema.safeParse(ENTERPRISE_EMPTY).error!.issues);
    expect(e).toEqual({
      name: "Enter your full name.",
      email: "Enter a work email, like name@academy.com.",
      organization: "Enter your organization's name.",
      role: "Choose your role.",
      academies: "Choose how many academies.",
      consent: "We need your permission to contact you about this request.",
    });
    const valid = {
      name: "  Reem Haddad ",
      email: "reem@group.example",
      organization: "Gulf Sports Group",
      role: "operations",
      academies: "2-5",
      consent: true,
    };
    const ok = enterpriseSchema.parse(valid);
    expect(ok.name).toBe("Reem Haddad");
    expect(ok.message).toBeUndefined();
    for (const academies of ["branches", "2-5", "gt5", "authority"])
      expect(enterpriseSchema.safeParse({ ...valid, academies }).success).toBe(true);
    for (const role of ["owner", "operations", "finance", "official", "it"])
      expect(enterpriseSchema.safeParse({ ...valid, role }).success).toBe(true);
    expect(enterpriseSchema.safeParse({ ...valid, role: "coach" }).success).toBe(false);
    expect(enterpriseSchema.safeParse({ ...valid, academies: "lt50" }).success).toBe(false);
    const long = zodIssuesToFieldErrors(
      enterpriseSchema.safeParse({ ...valid, message: "x".repeat(2001) }).error!.issues,
    );
    expect(long).toEqual({ message: "Keep it under 2,000 characters." });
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

  it("contact: any address, a closed topic list and a message of at least two characters", () => {
    const e = zodIssuesToFieldErrors(contactSchema.safeParse(CONTACT_EMPTY).error!.issues);
    expect(e).toEqual({
      name: "Enter your name.",
      email: "Enter an email address, like name@example.com.",
      topic: "Choose what you are asking about.",
      message: "Write a few words so we know how to help.",
    });
    const valid = {
      name: " Huda Saleh ",
      email: "huda@gmail.example",
      topic: "family-help",
      message: " The pickup code did not arrive. ",
      website: "",
    };
    const ok = contactSchema.parse(valid);
    expect(ok).toEqual({
      name: "Huda Saleh",
      email: "huda@gmail.example",
      topic: "family-help",
      message: "The pickup code did not arrive.",
    });
    for (const topic of ["sales", "academy-help", "family-help", "privacy", "press", "other"])
      expect(contactSchema.safeParse({ ...valid, topic }).success).toBe(true);
    expect(contactSchema.safeParse({ ...valid, topic: "jobs" }).success).toBe(false);
    expect(contactSchema.safeParse({ ...valid, message: "x".repeat(2001) }).success).toBe(false);
  });

  it("newsletter: an address and one of the lists (two, and one per add-on), nothing else kept", () => {
    expect(
      newsletterSchema.parse({ email: " a@example.com ", list: "letter", website: "" }),
    ).toEqual({ email: "a@example.com", list: "letter" });
    expect(newsletterSchema.safeParse({ email: "a@example.com", list: "releases" }).success).toBe(
      true,
    );
    expect(newsletterSchema.parse({ email: "a@example.com", list: "addon-payroll-wps" })).toEqual({
      email: "a@example.com",
      list: "addon-payroll-wps",
    });
    expect(newsletterSchema.safeParse({ email: "a@example.com", list: "addon-pay" }).success).toBe(
      false,
    );
    const e = zodIssuesToFieldErrors(
      newsletterSchema.safeParse({ email: "nope", list: "weekly" }).error!.issues,
    );
    expect(e).toEqual({
      email: "Enter an email address, like name@example.com.",
      list: "Choose a list.",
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
