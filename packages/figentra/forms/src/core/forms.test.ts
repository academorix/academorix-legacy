import { z } from "zod";
import { describe, expect, it } from "vitest";

import { defineForm } from "./define-form";
import {
  errorsUnder,
  FORM_ERROR,
  serverErrorToFieldErrors,
  zodIssuesToFieldErrors,
} from "./errors";
import { fromMinorUnits, toMinorUnits } from "./money";
import { applyServerErrors, errorAt, formResolver, toRhfErrors } from "./resolver";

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
