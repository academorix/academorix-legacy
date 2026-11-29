import { describe, expect, it } from "vitest";

import { checkAnswers, fieldCount, nextVersion, prepareDocument } from "../forms-domain.function";

const doc = (target = "people.registration") => ({
  format: 1,
  key: "ignored",
  version: 99,
  title: { en: "Registration", ar: "التسجيل", ru: "Регистрация" },
  sections: [
    {
      id: "child",
      title: { en: "Child" },
      fields: [
        { key: "name", kind: "text", label: { en: "Name" }, required: true },
        { key: "kit", kind: "switch", label: { en: "Needs kit" } },
        {
          key: "size",
          kind: "select",
          label: { en: "Size" },
          options: [{ id: "s", label: { en: "S" } }],
          visibleWhen: { field: "kit", op: "equals", value: true },
        },
      ],
    },
  ],
  submit: { target },
});

describe("forms domain", () => {
  it("the URL key and server version win over the client's", () => {
    const r = prepareDocument(doc(), "registration", 3);
    expect(r.ok && [r.document.key, r.document.version]).toEqual(["registration", 3]);
  });

  it("refuses an unknown submission target", () => {
    const r = prepareDocument(doc("billing.invoice"), "registration", 1);
    expect(r).toMatchObject({ ok: false, issues: [{ path: "submit.target" }] });
  });

  it("refuses a document the schema rejects, with a path", () => {
    const bad = doc();
    bad.sections[0]!.fields[2]!.visibleWhen = { field: "later", op: "equals", value: true };
    const r = prepareDocument(bad, "registration", 1);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.issues[0]!.path).toBe("sections.0.fields.2.visibleWhen.field");
  });

  it("refuses something that is not a document", () => {
    expect(prepareDocument(null, "registration", 1).ok).toBe(false);
  });

  it("a draft takes the version after the highest published", () => {
    expect(nextVersion([])).toBe(1);
    expect(nextVersion([1, 3, 2])).toBe(4);
  });

  it("counts fields across sections", () => {
    const r = prepareDocument(doc(), "registration", 1);
    expect(r.ok && fieldCount(r.document)).toBe(3);
  });

  it("checks answers with the renderer's rules and drops hidden fields", () => {
    const r = prepareDocument(doc(), "registration", 1);
    if (!r.ok) throw new Error("fixture");
    expect(checkAnswers(r.document, { name: "", kit: false })).toMatchObject({
      ok: false,
      errors: [{ field: "name" }],
    });
    expect(checkAnswers(r.document, { name: "Sam", kit: false, size: "s" })).toEqual({
      ok: true,
      answers: { name: "Sam", kit: false },
    });
    expect(checkAnswers(r.document, { name: "Sam", kit: true, size: "xl" }).ok).toBe(false);
    expect(checkAnswers(r.document, "nope").ok).toBe(false);
  });
});
