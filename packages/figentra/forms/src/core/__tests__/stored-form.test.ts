import { describe, expect, it } from "vitest";

import { FORM_ERROR } from "../errors";
import {
  describeSubmission,
  formFromStored,
  storedFormDefaults,
  storedFormSchema,
  type StoredForm,
} from "../stored-form";

const doc: StoredForm = {
  format: 1,
  key: "registration",
  version: 2,
  title: { en: "Registration", ar: "التسجيل" },
  submit: { target: "registration" },
  sections: [
    {
      id: "child",
      title: { en: "Child" },
      fields: [
        { key: "firstName", kind: "text", label: { en: "First name", ar: "الاسم" }, required: true },
        {
          key: "level",
          kind: "select",
          label: { en: "Level" },
          required: true,
          options: [
            { id: "beginner", label: { en: "Beginner" } },
            { id: "advanced", label: { en: "Advanced" } },
          ],
        },
      ],
    },
    {
      id: "extra",
      title: { en: "Extra" },
      fields: [
        {
          key: "clubName",
          kind: "text",
          label: { en: "Current club" },
          required: true,
          visibleWhen: { field: "level", op: "equals", value: "advanced" },
        },
        { key: "email", kind: "email", label: { en: "Email" } },
        { key: "age", kind: "number", label: { en: "Age" }, validation: { min: 3, max: 18 } },
        { key: "consent", kind: "switch", label: { en: "I agree" }, required: true },
      ],
    },
  ],
};

const ctx = { locales: ["ar", "en"] };

describe("storedFormSchema", () => {
  it("accepts a valid document", () => {
    expect(storedFormSchema.safeParse(doc).success).toBe(true);
  });

  it("rejects duplicate keys, option-less selects and forward rules", () => {
    const bad = structuredClone(doc);
    bad.sections[0]!.fields.push({ key: "firstName", kind: "text", label: { en: "Dup" } });
    bad.sections[0]!.fields[1]!.options = [];
    bad.sections[0]!.fields[0]!.visibleWhen = { field: "consent", op: "filled" };
    const r = storedFormSchema.safeParse(bad);
    expect(r.success).toBe(false);
    const messages = r.error!.issues.map((i) => i.message);
    expect(messages).toContain("Field keys must be unique.");
    expect(messages).toContain("Add at least one option.");
    expect(messages).toContain("A rule can only depend on an earlier field.");
  });

  it("rejects an unknown kind and an empty label", () => {
    const bad = structuredClone(doc) as unknown as { sections: { fields: object[] }[] };
    bad.sections[0]!.fields[0] = { key: "x", kind: "script", label: {} };
    expect(storedFormSchema.safeParse(bad).success).toBe(false);
  });
});

describe("formFromStored", () => {
  const form = formFromStored(doc, ctx);
  const valid = { ...storedFormDefaults(doc), firstName: "Sara", level: "beginner", consent: true };

  it("maps sections to steps and localises labels", () => {
    expect(form.id).toBe("stored.registration.v2");
    expect(form.steps.map((s) => s.id)).toEqual(["child", "extra"]);
    expect(form.fieldsFor().find((f) => f.name === "firstName")?.label).toBe("الاسم");
    expect(form.fieldsFor().find((f) => f.name === "level")?.label).toBe("Level");
  });

  it("parses valid values and drops hidden ones", () => {
    const r = form.parse({ ...valid, clubName: "stale" });
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.data).not.toHaveProperty("clubName");
  });

  it("requires a conditional field only while it is visible", () => {
    expect(form.validate(valid).clubName).toBeUndefined();
    expect(form.validate({ ...valid, level: "advanced" }).clubName).toBe("This field is required.");
  });

  it("does not block a submit on a bad value in a hidden field", () => {
    expect(form.parse({ ...valid, clubName: "x".repeat(500) }).ok).toBe(true);
  });

  it("validates kinds and required switches", () => {
    const errors = form.validate({
      ...valid,
      email: "nope",
      age: 40,
      consent: false,
      level: "pro",
    });
    expect(errors.email).toBe("Enter a valid email.");
    expect(errors.age).toBe("Enter 18 or less.");
    expect(errors.consent).toBe("This must be accepted.");
    expect(errors.level).toBeDefined();
    expect(errors[FORM_ERROR]).toBeUndefined();
  });

  it("validates one step at a time", () => {
    expect(Object.keys(form.validateStep("child", storedFormDefaults(doc)))).toEqual([
      "firstName",
      "level",
    ]);
  });
});

describe("describeSubmission", () => {
  it("keeps an old submission readable, including keys a later version removed", () => {
    const rows = describeSubmission(
      doc,
      { level: "advanced", legacy: "kept" },
      { locales: ["en"] },
    );
    expect(rows).toEqual([
      { key: "level", label: "Level", value: "Advanced" },
      { key: "legacy", label: "legacy", value: "kept" },
    ]);
  });
});
