import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canPublish,
  countTemplates,
  filterTemplates,
  languageGaps,
  sectionsLine,
  sportsOf,
  TEMPLATE_TINTS,
  type TemplateCard,
} from "./templates-view.ts";

const card = (id: string, over: Partial<TemplateCard>): TemplateCard => ({
  id,
  name: id,
  status: "live",
  sports: [],
  sections: ["Hero", "Fixtures", "Age groups", "Coaches", "Fees", "Contact"],
  ready: { en: 100, ar: 100, ru: 100 },
  gaps: { en: [], ar: [], ru: [] },
  version: 1,
  draft: null,
  at: "2026-11-10T10:00:00Z",
  usedBy: 0,
  names: { en: id, ar: "", ru: "" },
  colour: "green",
  ...over,
});
const sportName = (k: string) => ({ football: "Football", swimming: "Swimming" })[k] ?? k;

const cards = [
  card("Football club", { sports: ["football"] }),
  card("Swim school", { sports: ["swimming"], ready: { en: 100, ar: 100, ru: 86 } }),
  card("Racket sports", {
    status: "draft",
    sports: ["tennis"],
    ready: { en: 100, ar: 100, ru: 0 },
  }),
  card("Classic one page", { status: "retired" }),
];

test("filter by search, status, sport and a language that is fully written", () => {
  const q = { search: "", status: "all" as const, sport: null, locale: null };
  assert.equal(filterTemplates(cards, q, sportName).length, 4);
  assert.equal(
    filterTemplates(cards, { ...q, search: "swimming" }, sportName)[0]?.id,
    "Swim school",
  );
  assert.equal(filterTemplates(cards, { ...q, status: "draft" }, sportName).length, 1);
  // A template for any sport suits every sport filter.
  assert.deepEqual(
    filterTemplates(cards, { ...q, sport: "football" }, sportName).map((c) => c.id),
    ["Football club", "Classic one page"],
  );
  assert.equal(filterTemplates(cards, { ...q, locale: "ru" }, sportName).length, 2);
  assert.equal(filterTemplates(cards, { ...q, search: "cricket" }, sportName).length, 0);
});

test("counts per status and the languages not fully written", () => {
  assert.deepEqual(countTemplates(cards), { all: 4, live: 2, draft: 1, retired: 1 });
  assert.deepEqual(languageGaps(cards[1]!), ["ru"]);
  assert.deepEqual(languageGaps(cards[0]!), []);
});

test("the card names four sections and counts the rest", () => {
  assert.deepEqual(sectionsLine(cards[0]!.sections), {
    names: ["Hero", "Fixtures", "Age groups", "Coaches"],
    more: 2,
  });
  assert.equal(sectionsLine(["Hero"]).more, 0);
});

test("publish is off while a check is a gap, a warning does not stop it", () => {
  assert.equal(
    canPublish({
      checks: [{ state: "ready", code: "languages_ready", locales: ["en", "ar", "ru"] }],
    }),
    true,
  );
  assert.equal(
    canPublish({
      checks: [
        { state: "gap", code: "language_gap", locale: "ru", phrases: 14, titles: 2 },
        { state: "ready", code: "limits_ok" },
      ],
    }),
    false,
  );
  // A text over its limit stops a publish too.
  assert.equal(
    canPublish({
      checks: [
        { state: "ready", code: "languages_ready", locales: ["en", "ar", "ru"] },
        { state: "gap", code: "limits", names: ["name"] },
      ],
    }),
    false,
  );
});

test("every template colour has a tint", () => {
  assert.deepEqual(Object.keys(TEMPLATE_TINTS).sort(), [
    "amber",
    "blue",
    "graphite",
    "green",
    "orange",
    "rose",
    "teal",
    "violet",
  ]);
  for (const t of Object.values(TEMPLATE_TINTS))
    assert.match(t.accent + t.ink, /^#[0-9a-f]{6}#[0-9a-f]{6}$/);
});

test("the sport filter lists each sport once", () => {
  assert.deepEqual(sportsOf(cards), ["football", "swimming", "tennis"]);
});
