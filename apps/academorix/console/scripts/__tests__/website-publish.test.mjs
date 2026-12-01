#!/usr/bin/env node
/*
 * Settings, Publish, History and Start in the Website editor (canvas EditorSettings, EditorPublish,
 * EditorHistory, EditorStart, SiteTemplates): the pure parts in `publish-model.ts` and
 * `start-pages.ts` (the starting documents themselves are the domain's `buildStarterDocument`, built
 * from the words the server sends with each template). Texts not translated yet, the change list grouped by page, the own-domain
 * add-on line read from the price book only, a kept version compared with what is live, and the
 * four starting documents: each passes the domain's draft and safety checks, creates the board's
 * page counts, and is suggested from the academy's shape.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  ADD_ONS,
  STARTER_LAYOUTS,
  STARTER_WORD_NAMES,
  buildStarterDocument,
  siteChanges,
  siteSafetyProblems,
  siteV2Problems,
  starterOffered,
  suggestLayout,
} from "../../../../../packages/academorix/domain/src/index.ts";
import {
  changeCountOf,
  changeLines,
  chosenCount,
  compareVersions,
  missingByPlace,
  missingTranslations,
  ownDomainLine,
  pageAtPath,
} from "../../src/components/website/publish-model.ts";
import { startPages } from "../../src/components/website/start-pages.ts";

const POLICY_PATHS = ["/privacy", "/terms", "/refunds", "/safeguarding"];
const TEMPLATES = STARTER_LAYOUTS;
// The words a template carries come from the server; any words in every language do for the shape.
const WORDS = Object.fromEntries(
  STARTER_WORD_NAMES.map((n) => [n, { en: `${n} en`, ar: `${n} ar`, ru: `${n} ru` }]),
);
const NEEDS = { branches: { what: "branches", min: 2 }, sports: { what: "sports", min: 3 } };
const suggestTemplate = suggestLayout;
const templateOffered = (id, shape) => starterOffered(NEEDS[id] ?? null, shape);
const startDocument = ({ template, ...input }) => buildStarterDocument(template, WORDS, input);

const base = () => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: {
    links: [{ label: { en: "Timetable", ar: "الجدول" }, href: "/timetable" }],
    button: null,
  },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home", ar: "الرئيسية" },
      sections: [
        { id: "hero", kind: "hero", title: { en: "Sport for every child" } },
        { id: "faq", kind: "faq", title: { en: "Questions", ar: "أسئلة" }, items: [] },
        { id: "gone", kind: "text", title: { en: "Hidden one" }, hidden: true },
      ],
    },
  ],
  seo: { title: { en: "Elite Sports Academy" } },
});

test("texts not translated: written in the default language, missing in the other, hidden skipped", () => {
  const doc = base();
  const missing = missingTranslations(doc, "ar");
  assert.deepEqual(
    missing.map((m) => [m.place.type, m.field]),
    [
      ["frame", "title"],
      ["section", "title"],
    ],
  );
  assert.deepEqual(missingTranslations(doc, "en"), [], "the default language is never missing");
  const groups = missingByPlace([...missing, { place: missing[1].place, field: "label" }]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[1].fields, ["title", "label"]);
});

test("the change list: pages first, then sections grouped by the page they are on, then settings", () => {
  const before = base();
  const after = structuredClone(before);
  after.pages[0].sections[0].title.en = "Sport for every child in Dubai";
  after.pages[0].sections.splice(1, 1); // faq removed
  after.pages[0].sections.push({
    id: "trials",
    kind: "trials",
    title: { en: "Trials" },
    items: [],
  });
  after.pages.push({ id: "branches", path: "/branches", title: { en: "Branches" }, sections: [] });
  after.locales = ["en"];
  const lines = changeLines(siteChanges(before, after), before, after);
  const shape = lines.map((l) => (l.type === "settings" ? "settings" : `${l.type}.${l.kind}`));
  assert.ok(shape.indexOf("page.added") < shape.indexOf("section.added"));
  assert.ok(shape.includes("section.removed"));
  assert.equal(shape.at(-1), "settings");
  const removed = lines.find((l) => l.type === "section" && l.kind === "removed");
  assert.equal(removed.pageId, "home", "a removed section is named on the page it was on");
  assert.ok(changeCountOf(lines) >= 4);
  assert.deepEqual(changeLines(siteChanges(before, before), before, before), []);
  assert.equal(changeLines(siteChanges(before, before), before, before, true)[0].type, "design");
});

test("the own-domain line comes from the price book only, never a price it does not hold", () => {
  const perPlan = ADD_ONS.own_domain.perPlan;
  for (const plan of Object.keys(perPlan)) {
    const line = ownDomainLine(perPlan, plan, "AED");
    const s = perPlan[plan];
    if (s.kind === "price") {
      assert.equal(line.kind, "price");
      assert.equal(line.amountMinor, s.amount.AED);
      assert.ok(Number.isInteger(line.amountMinor));
    } else assert.equal(line.kind, s.kind);
  }
  // A plan we can't read: the one price every plan shares, else nothing.
  const every = {
    starter: { kind: "price", amount: { AED: 2900 } },
    pro: { kind: "price", amount: { AED: 2900 } },
  };
  assert.deepEqual(ownDomainLine(every, null, "AED"), {
    kind: "price",
    amountMinor: 2900,
    currency: "AED",
    everyPlan: true,
  });
  const mixed = { starter: { kind: "price", amount: { AED: 2900 } }, pro: { kind: "included" } };
  assert.equal(ownDomainLine(mixed, null, "AED").kind, "unknown");
  assert.equal(
    ownDomainLine(every, "starter", "USD").kind,
    "unknown",
    "no amount in that currency",
  );
});

test("a kept version against what is live: differences only, or everything", () => {
  const live = base();
  const version = structuredClone(live);
  version.pages[0].sections[0].title.en = "Sport for all";
  version.pages[0].sections.splice(1, 1);
  version.locales = ["en"];
  const rows = compareVersions(version, live, "en");
  const hero = rows.find((r) => r.id === "hero");
  assert.deepEqual(hero.version, { type: "text", text: "Sport for all" });
  assert.deepEqual(hero.live, { type: "text", text: "Sport for every child" });
  assert.equal(rows.find((r) => r.id === "faq").version.type, "absent");
  assert.ok(rows.some((r) => r.id === "locales" && r.changed));
  assert.ok(rows.every((r) => r.changed));
  assert.ok(compareVersions(version, live, "en", true).length > rows.length);
  assert.equal(compareVersions(live, live, "en").length, 0);
});

const shapes = {
  elite: { branches: 3, sports: 4 },
  dunes: { branches: 1, sports: 1 },
  twoSports: { branches: 1, sports: 3 },
};

test("the suggestion follows the academy's shape; templates its shape can't use are not offered", () => {
  assert.equal(suggestTemplate(shapes.elite), "branches");
  assert.equal(suggestTemplate(shapes.dunes), "one");
  assert.equal(suggestTemplate(shapes.twoSports), "sports");
  assert.equal(templateOffered("branches", shapes.dunes), false);
  assert.equal(templateOffered("sports", shapes.dunes), false);
  assert.equal(templateOffered("full", shapes.dunes), true);
  assert.equal(templateOffered("one", shapes.elite), true);
});

const input = (template, overrides = {}) => ({
  template,
  defaultLocale: "en",
  locales: ["en", "ar"],
  preset: "bold",
  mode: "system",
  headline: "Sport for every child in Dubai",
  eyebrow: { en: "Football · Swimming", ar: "كرة القدم · السباحة" },
  branchRefs: ["scp_downtown01", "scp_marina0002", "scp_alain00003"],
  email: "hello@elitesports.example",
  phone: "+971 4 555 0100",
  fees: true,
  ...overrides,
});

test("every starting document passes the draft check and the safety check", () => {
  for (const template of TEMPLATES)
    for (const extra of [
      {},
      { branchRefs: ["scp_downtown01"], email: null, phone: null, fees: false },
      { defaultLocale: "ar", locales: ["ar", "en", "ru"] },
      { headline: "" },
    ]) {
      const doc = startDocument(input(template, extra));
      assert.deepEqual(
        siteV2Problems(doc, { complete: false }),
        [],
        `${template} ${JSON.stringify(extra)}`,
      );
      assert.deepEqual(siteSafetyProblems(doc), [], `${template} safety`);
      for (const p of doc.pages)
        for (const [k, v] of Object.entries(p.title))
          assert.ok(doc.locales.includes(k) && v, "a title carries only the site's languages");
    }
});

test("the page counts the boards print (Elite: 3 branches, 4 sports; Dunes: 1 and 1)", () => {
  const count = (t, extra) => startPages(startDocument(input(t, extra))).count;
  assert.equal(count("one"), 5);
  assert.equal(count("branches"), 12);
  assert.equal(count("sports"), 8);
  assert.equal(count("full"), 18);
  assert.equal(count("full", { branchRefs: ["scp_downtown01"] }), 14, "Dunes: no branch pages");
  assert.equal(
    count("full", { branchRefs: ["scp_downtown01"], fees: false }),
    13,
    "no fees page without fees",
  );
  const rows = startPages(startDocument(input("branches"))).rows;
  assert.deepEqual(
    rows.map((r) => (r.type === "page" ? r.path : r.type)),
    ["/", "/timetable", "/branches", "branchPages", "/trial", "/contact", "policies"],
  );
  assert.equal(rows.find((r) => r.type === "policies").count, POLICY_PATHS.length);
});

test("the starting document fills from the academy's records only, never a child", () => {
  const doc = startDocument(input("branches"));
  assert.equal(chosenCount(doc, "branches"), 3, "every branch gets its page");
  assert.equal(chosenCount(doc, "programmes"), 0, "programmes wait for the owner to choose");
  assert.ok(pageAtPath(doc, "/contact"));
  const contact = pageAtPath(doc, "/contact").sections[0];
  assert.equal(contact.email, "hello@elitesports.example");
  assert.equal(doc.generated.branch, true);
  assert.equal(startDocument(input("one")).generated.branch, false);
  // The branch label stays empty: an internal name is never copied to the public site.
  const branches = pageAtPath(doc, "/branches").sections[0];
  assert.ok(branches.items.every((i) => Object.keys(i.label).length === 0));
  // A reference that is not a branch's public id is left out (the draft save would refuse it).
  const odd = startDocument(
    input("branches", { branchRefs: ["scp_downtown01", "oops", "scp_marina0002"] }),
  );
  assert.equal(chosenCount(odd, "branches"), 2);
});

test("the screens follow the rules the boards pin", () => {
  const src = (f) =>
    readFileSync(new URL(`../../src/components/website/${f}`, import.meta.url), "utf8");
  const settings = src("settings-drawer.tsx");
  // The academy name is the brand's: a link there, never a second place to edit it.
  assert.match(settings, /to="\/settings\/branding"/);
  // The own-domain price comes from the price book, through formatMoney.
  const words = src("publish-words.tsx");
  assert.match(words, /ADD_ONS\.own_domain\.perPlan/);
  assert.match(settings, /useOwnDomainLine\(\)/);
  assert.match(src("start.tsx"), /useOwnDomainPrice\(\)/);
  for (const f of [settings, words, src("start.tsx")]) {
    assert.match(f, /formatMoney\(|useOwnDomainPrice/);
    assert.doesNotMatch(f, /29\.00|2_?900/);
  }
  // Danger actions ask first (going-back.tsx: confirm it's you, then the question).
  const back = src("going-back.tsx");
  assert.match(back, /offlineConfirmTitle/);
  assert.match(back, /classicConfirmTitle/);
  assert.match(settings, /useGoingBack\(/);
  const history = src("history.tsx");
  assert.match(history, /export function WebsiteHistory\(/);
  assert.match(history, /replaceTitle/, "a draft with changes asks before it is replaced");
  const start = src("start.tsx");
  assert.match(start, /export function WebsiteStart\(/);
  assert.match(start, /siteV2Problems\(draftDoc, \{ complete: false \}\)/);
  assert.match(
    start,
    /useSiteTemplatePreview\(/,
    "the last step asks the server for the same document",
  );
  const publish = src("publish-dialog.tsx");
  assert.match(publish, /isApiError\(e, "aborted"\)/, "a version conflict reloads");
  assert.match(publish, /setPublishHalf/, "the split result stays on screen");
});
