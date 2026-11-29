import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addField,
  addSection,
  blankForm,
  checkDocument,
  earlierFields,
  editLanguage,
  moveField,
  optionsFromLines,
  removeField,
  renameField,
  setText,
  uniqueKey,
} from "../forms-model";

const base = () => blankForm("registration", "people.registration", "en", "Sign up", "About you");

describe("forms editor model (row 12.37)", () => {
  it("setText edits one language and drops it when emptied", () => {
    assert.deepEqual(setText({ en: "Name", ar: "الاسم" }, "en", "Full name"), {
      en: "Full name",
      ar: "الاسم",
    });
    assert.deepEqual(setText({ en: "Name", ar: "الاسم" }, "ar", " "), { en: "Name" });
  });

  it("editLanguage keeps the two-letter code", () => {
    assert.equal(editLanguage("en-XA"), "en");
    assert.equal(editLanguage("ar"), "ar");
  });

  it("a blank form fails the stored schema until it has a field", () => {
    const empty = checkDocument(base());
    assert.equal(empty.ok, false);
    const one = checkDocument(addField(base(), 0, "text", "en", "Name"));
    assert.equal(one.ok, true);
  });

  it("addField picks unique keys and gives choice fields an option", () => {
    let d = addField(base(), 0, "text", "en", "Name");
    d = addField(d, 0, "select", "en", "Shirt size");
    const [a, b] = d.sections[0]!.fields;
    assert.equal(a!.key, "field");
    assert.equal(b!.key, "field_2");
    assert.equal(b!.options?.length, 1);
    assert.equal(uniqueKey("x", ["x", "x_2"]), "x_3");
  });

  it("moveField reorders within a section", () => {
    let d = addField(base(), 0, "text", "en", "A");
    d = addField(d, 0, "text", "en", "B");
    d = addField(d, 0, "text", "en", "C");
    d = moveField(d, 0, "field_3", "field");
    assert.deepEqual(
      d.sections[0]!.fields.map((f) => f.key),
      ["field_3", "field", "field_2"],
    );
  });

  it("removeField drops the rules that depended on it", () => {
    let d = addField(base(), 0, "switch", "en", "Has allergies");
    d = addField(d, 0, "textarea", "en", "Which?");
    d.sections[0]!.fields[1]!.visibleWhen = { field: "field", op: "equals", value: true };
    d = removeField(d, "field");
    assert.equal(d.sections[0]!.fields[0]!.visibleWhen, undefined);
  });

  it("renameField follows the rules that point at it", () => {
    let d = addField(base(), 0, "switch", "en", "Has allergies");
    d = addField(d, 0, "textarea", "en", "Which?");
    d.sections[0]!.fields[1]!.visibleWhen = { field: "field", op: "filled" };
    d = renameField(d, "field", "allergies");
    assert.equal(d.sections[0]!.fields[0]!.key, "allergies");
    assert.equal(d.sections[0]!.fields[1]!.visibleWhen?.field, "allergies");
  });

  it("earlierFields spans sections and stops before the field", () => {
    let d = addField(base(), 0, "text", "en", "A");
    d = addSection(d, "en", "More");
    d = addField(d, 1, "text", "en", "B");
    assert.deepEqual(
      earlierFields(d, "field_2").map((f) => f.key),
      ["field"],
    );
    assert.deepEqual(earlierFields(d, "field"), []);
  });

  it("optionsFromLines keeps existing ids and other languages", () => {
    const prev = [{ id: "s", label: { en: "Small", ar: "صغير" } }];
    const out = optionsFromLines("Small\nLarge\n", "en", prev);
    assert.deepEqual(out[0], { id: "s", label: { en: "Small", ar: "صغير" } });
    assert.equal(out[1]!.id, "option_2");
    assert.deepEqual(out[1]!.label, { en: "Large" });
  });

  it("a rule on a later field is rejected, as the service would", () => {
    let d = addField(base(), 0, "text", "en", "A");
    d = addField(d, 0, "text", "en", "B");
    d.sections[0]!.fields[0]!.visibleWhen = { field: "field_2", op: "filled" };
    const r = checkDocument(d);
    assert.equal(r.ok, false);
  });
});
