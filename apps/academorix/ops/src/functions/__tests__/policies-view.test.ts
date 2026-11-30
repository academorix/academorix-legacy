import assert from "node:assert/strict";
import { test } from "node:test";

import {
  blankSection,
  canAddSection,
  cardsOf,
  contentOf,
  formOf,
  freshSectionId,
  issuesIn,
  paragraphsOf,
  policyGaps,
  policyReadiness,
  sameContent,
  type PolicyVersion,
} from "../policies-view.function.ts";

const text = (en: string) => ({ en, ar: `${en} ar`, ru: `${en} ru` });
const content = () => ({
  title: text("Privacy"),
  sections: [
    {
      id: "collect",
      heading: text("What we collect"),
      paragraphs: { en: ["One.", "Two."], ar: ["واحد."], ru: ["Раз."] },
    },
  ],
});
const version = (kind: "privacy" | "refunds" | "terms", v: number): PolicyVersion => ({
  kind,
  version: v,
  publishedAt: "2026-11-01T10:00:00Z",
  publishedBy: "Lina Haddad",
  note: null,
  content: content(),
});

test("one card per kind, newest version first, a kind without a template has none", () => {
  const cards = cardsOf([version("privacy", 1), version("privacy", 3), version("terms", 2)]);
  assert.deepEqual(
    cards.map((c) => c.kind),
    ["privacy", "refunds", "terms"],
  );
  assert.deepEqual(
    cards[0]!.versions.map((v) => v.version),
    [3, 1],
  );
  assert.equal(cards[0]!.latest?.version, 3);
  assert.equal(cards[1]!.latest, null);
});

test("paragraphs are separated by blank lines, empty ones dropped", () => {
  assert.deepEqual(paragraphsOf("One.\n\n\n  Two.  \n\n"), ["One.", "Two."]);
  assert.deepEqual(paragraphsOf("  "), []);
});

test("the form and the content round-trip", () => {
  const c = content();
  assert.deepEqual(contentOf(formOf(c)), c);
  assert.equal(sameContent(c, formOf(c)), true);
  const f = formOf(c);
  const changed = { ...f, title: { ...f.title, en: "Privacy notice" } };
  assert.equal(sameContent(c, changed), false);
});

test("a new section gets an id no other has", () => {
  assert.equal(freshSectionId([{ id: "section-2" }]), "section-3");
  assert.equal(freshSectionId([]), "section-1");
  const f = formOf(content());
  const s = blankSection(f.sections);
  assert.equal(s.isNew, true);
  assert.notEqual(s.id, "collect");
});

test("issues are found by language and section", () => {
  const issues = [
    { problem: "text_missing", locale: "ru", section: "collect" },
    { problem: "title_missing", locale: "ar" },
  ] as const;
  assert.equal(issuesIn(issues, { locale: "en" }).length, 0);
  assert.equal(issuesIn(issues, { locale: "ru", section: "collect" }).length, 1);
  assert.equal(issuesIn(issues, { locale: "ar", section: null }).length, 1);
  assert.equal(issuesIn(issues, {}).length, 2);
});

test("sections stop at the limit the caller gives", () => {
  const f = formOf(content());
  assert.equal(canAddSection(f, 1), false);
  assert.equal(canAddSection(f, 2), true);
});

test("a language with no text stays out of the content; one with some text goes in whole", () => {
  const f = formOf(content());
  assert.deepEqual(Object.keys(contentOf(f).title).sort(), ["ar", "en", "ru"]);
  const withHindi = { ...f, title: { ...f.title, hi: "गोपनीयता" } };
  const c = contentOf(withHindi);
  assert.deepEqual(Object.keys(c.title).sort(), ["ar", "en", "hi", "ru"]);
  assert.deepEqual(c.sections[0]!.paragraphs.hi, []);
});

test("what a policy lacks per language, and how much of it is written", () => {
  const c = content();
  assert.deepEqual(policyGaps(c, "en"), []);
  assert.deepEqual(policyGaps(c, "hi"), ["title", "collect"]);
  const r = policyReadiness(c);
  assert.equal(r.percent.en, 100);
  assert.equal(r.percent.hi, 0);
  assert.deepEqual(r.gaps.hi, ["title", "collect"]);
  const half = { ...c, title: { ...c.title, hi: "गोपनीयता" } };
  assert.equal(policyReadiness(half).percent.hi, 50);
  assert.deepEqual(policyGaps(null, "en"), ["title"]);
});
