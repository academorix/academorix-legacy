import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SITE_LIMITS, emptySite, validateSite } from "@academorix/domain";

import { addPage, freePath, isDirty, move, newSection, withText } from "../website-editor-model";

describe("withText", () => {
  it("sets one language and keeps the others", () => {
    assert.deepEqual(withText({ en: "Hi", ar: "مرحبا" }, "en", "Hello"), {
      en: "Hello",
      ar: "مرحبا",
    });
  });
  it("drops an emptied language", () => {
    assert.deepEqual(withText({ en: "Hi", ru: "Привет" }, "ru", ""), { en: "Hi" });
  });
});

describe("move", () => {
  it("swaps neighbours and ignores moves off the ends", () => {
    assert.deepEqual(move([1, 2, 3], 0, 1), [2, 1, 3]);
    assert.deepEqual(move([1, 2, 3], 0, -1), [1, 2, 3]);
    assert.deepEqual(move([1, 2, 3], 2, 1), [1, 2, 3]);
  });
});

describe("pages", () => {
  it("adds pages on free paths up to the limit", () => {
    let doc = emptySite("Falcons");
    assert.equal(freePath(doc), "/page");
    doc = addPage(doc)!;
    assert.equal(freePath(doc), "/page-2");
    while (doc.pages.length < SITE_LIMITS.pages) doc = addPage(doc)!;
    assert.equal(addPage(doc), null);
  });
  it("a filled-in new page validates", () => {
    const doc = addPage(emptySite("Falcons"))!;
    doc.pages[1]!.title = { en: "Programs" };
    assert.deepEqual(validateSite(doc), []);
  });
});

describe("newSection", () => {
  it("creates every kind; empty required texts are reported, not crashed on", () => {
    for (const kind of ["hero", "text", "features", "cta", "contact", "events"] as const) {
      const doc = emptySite("Falcons");
      doc.pages[0]!.sections.push(newSection(kind));
      assert.ok(
        validateSite(doc).some((p) => p.startsWith("pages[0].sections[1]")),
        kind,
      );
    }
  });
});

describe("isDirty", () => {
  it("compares by content", () => {
    assert.equal(isDirty(emptySite("A"), emptySite("A")), false);
    assert.equal(isDirty(emptySite("A"), emptySite("B")), true);
  });
});
