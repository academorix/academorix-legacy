/**
 * `/llms.txt` and the facts page (GEO audit L11, L14): built from the content loader, nothing
 * invented, no personal data; a locale whose headings are still a draft is held back.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { ASSET_LOCALES } = await import("../../src/functions/i18n/locale.function.ts");
const { FACTS_DRAFT_LOCALES, FACTS_LABELS, FACTS_PATH } =
  await import("../../src/functions/marketing/facts-labels.function.ts");
const { llmsTxt, planLine } = await import("../../src/functions/marketing/llms.function.ts");

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

const FACTS = {
  name: "Academorix",
  url: "https://academorix.com",
  tagline: "The operating system for sports academies.",
  summary: "Schedules, squads and payments\nfor sports academies.",
  description: "One platform for academy owners, coaches, families and athletes.",
  glance: [{ value: "4", label: "personas: owner, coach, family and athlete" }],
  audiences: [
    {
      title: "Coaches",
      summary: "Less clipboard.",
      url: "https://academorix.com/solutions/coaches",
    },
  ],
  featuresSummary: "Scheduling and attendance.",
  featureAreas: [{ title: "Schedule", url: "https://academorix.com/product#schedule" }],
  sports: [{ title: "Football", url: "https://academorix.com/sports/football" }],
  plans: [
    {
      name: "Starter",
      forWho: "Small academies",
      limits: "50 athletes",
      prices: ["AED 249", "$68"],
      from: false,
    },
    {
      name: "Enterprise",
      forWho: "Groups",
      limits: "Unlimited",
      prices: ["AED 2,500"],
      from: true,
    },
    { name: "Unpriced", forWho: "", limits: "", prices: [], from: false },
  ],
  trial: "Not sure yet? Try it free for 15 days.",
  pricingNotes: ["No setup fee"],
  pricingUrl: "https://academorix.com/pricing",
  regions: [{ region: "United Arab Emirates", currency: "AED" }],
  languages: ["English", "العربية", "Русский"],
  company: "Academorix is a brand of Figentra Technologies FZ-LLC.",
  contactEmail: "hello@academorix.com",
  pages: [{ title: "Pricing", summary: "Plans.", url: "https://academorix.com/pricing" }],
  resources: [{ title: "Help", url: "https://academorix.com/resources/help" }],
  legal: [{ title: "Privacy", url: "https://academorix.com/legal/privacy" }],
};

test("llms.txt: an H1, a quoted summary, then H2 sections of facts and links", () => {
  const txt = llmsTxt(FACTS, FACTS_LABELS.en);
  const lines = txt.split("\n");
  assert.equal(lines[0], "# Academorix");
  // A line break inside content never breaks the summary line.
  assert.equal(
    lines[2],
    "> The operating system for sports academies. Schedules, squads and payments for sports academies.",
  );
  const headings = lines.filter((l) => l.startsWith("## ")).map((l) => l.slice(3));
  const L = FACTS_LABELS.en;
  assert.deepEqual(headings, [
    L.glance,
    L.who,
    L.features,
    L.sports,
    L.pricing,
    L.countries,
    L.languages,
    L.company,
    L.pages,
    L.resources,
    L.legal,
    L.contact,
  ]);
  assert.ok(txt.includes("- [Coaches](https://academorix.com/solutions/coaches): Less clipboard."));
  assert.ok(txt.includes("- [Schedule](https://academorix.com/product#schedule)\n"));
  assert.ok(txt.includes("- United Arab Emirates (AED)"));
  assert.ok(txt.includes("This website is available in English, العربية, Русский."));
  assert.ok(txt.includes("- hello@academorix.com"));
  assert.ok(txt.endsWith("\n") && !txt.endsWith("\n\n"));
  assert.equal(/\n{3,}/.test(txt), false);
});

test("plans carry their prices per currency; a from-price plan says so", () => {
  const L = FACTS_LABELS.en;
  assert.equal(
    planLine(FACTS.plans[0], L),
    "**Starter** — Small academies — 50 athletes — AED 249, $68",
  );
  assert.equal(planLine(FACTS.plans[1], L), "**Enterprise** — Groups — Unlimited — from AED 2,500");
  assert.equal(planLine(FACTS.plans[2], L), "**Unpriced**");
});

test("an empty section is left out, never printed empty", () => {
  const txt = llmsTxt({ ...FACTS, sports: [], glance: [], legal: [] }, FACTS_LABELS.en);
  for (const h of [FACTS_LABELS.en.sports, FACTS_LABELS.en.glance, FACTS_LABELS.en.legal])
    assert.equal(txt.includes(`## ${h}`), false, h);
});

test("the builder and the labels state no product fact: no digits, prices or ratings", () => {
  for (const [locale, labels] of Object.entries(FACTS_LABELS)) {
    for (const [key, text] of Object.entries(labels)) {
      assert.equal(/\d/.test(text), false, `${locale}.${key} carries a number`);
      assert.equal(/rating|review|award|#1|best/i.test(text), false, `${locale}.${key}`);
    }
  }
  const builder = read("../../src/functions/marketing/llms.function.ts").replace(
    /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    "",
  );
  assert.equal(/AED|USD|athlete|rating|review/i.test(builder), false);
});

test("labels have the same keys in every locale", () => {
  const keys = (l) => Object.keys(FACTS_LABELS[l]).sort();
  for (const l of ["ar", "ru"]) assert.deepEqual(keys(l), keys("en"), l);
  for (const l of ["en", "ar", "ru"])
    for (const [k, v] of Object.entries(FACTS_LABELS[l])) assert.ok(v.trim(), `${l}.${k}`);
});

test("facts are read through the content loader only, with nothing about a person", () => {
  const facts = read("../../src/functions/marketing/facts.function.ts");
  assert.match(facts, /from "\.\.\/\.\.\/constants\/marketing\/content"/);
  assert.equal(/content\/(docs|local|ar|ru|library)/.test(facts), false);
  const code = facts.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.equal(/guardian|child|athleteId|token/i.test(code), false);
  const route = read("../../src/app/llms.txt/route.ts");
  assert.match(route, /getSiteFacts\("en"\)/);
  assert.match(route, /text\/plain; charset=utf-8/);
});

test("the facts page is indexable in en, ar, ru; a draft locale is held back", () => {
  // Arabic and Russian labels were approved by the owner (2026-11-12). The twelve on-demand
  // languages have no hand-written facts labels (they read the English ones): all drafts.
  assert.deepEqual([...FACTS_DRAFT_LOCALES].sort(), [...ASSET_LOCALES].sort());
  assert.equal(
    FACTS_DRAFT_LOCALES.some((l) => ["en", "ar", "ru"].includes(l)),
    false,
  );
  assert.equal(FACTS_PATH, "/about/facts");
  // The mechanism stays: a locale put back in the list is noindex and out of the sitemap.
  const route = read("../../src/components/land/routes/facts-route.tsx");
  assert.match(route, /draft\s*\?\s*\{ index: false, follow: true \}/);
  assert.match(route, /alternates: !draft/);
  const sitemap = read("../../src/app/sitemap.ts");
  assert.match(sitemap, /LOCALES\.filter\(\(l\) => !FACTS_DRAFT_LOCALES\.includes\(l\)\)/);
});

/* ------------------------------------------------------------------------ /llms-full.txt (SEO-T13) */

const { llmsFullTxt, pageText } =
  await import("../../src/functions/marketing/llms-full.function.ts");

test("pageText reads the words of a page's sections and nothing else", () => {
  const sections = [
    {
      _type: "hero",
      _key: "k1",
      eyebrow: "Schedule",
      title: "One timetable",
      lede: "Sessions,\nspaces and coaches.",
      href: "/pricing",
      shot: { alt: "A picture", src: "/shots/a.webp", caption: "never read" },
      checks: ["Clash check", "Waitlist"],
      icon: "calendar",
      cards: [
        { title: "Rooms", body: "Each room has its own day." },
        { title: "Same", text: "Same" },
      ],
    },
    { _type: "faq", items: [{ q: "Is there a trial?", a: "Yes, 14 days." }], seo: { title: "no" } },
  ];
  assert.deepEqual(pageText(sections), [
    "Schedule",
    "One timetable",
    "Sessions, spaces and coaches.",
    "Clash check",
    "Waitlist",
    "Rooms",
    "Each room has its own day.",
    "Same",
    "Is there a trial?",
    "Yes, 14 days.",
  ]);
  // No ids, links, pictures, icons or settings leak in.
  const all = pageText(sections).join(" ");
  assert.doesNotMatch(all, /k1|\/pricing|webp|calendar|never read|A picture/);
  assert.deepEqual(pageText(sections, 3).length, 3, "the limit holds");
  assert.deepEqual(pageText(undefined), []);
});

test("/llms-full.txt is /llms.txt then a block per page that has words", () => {
  const body = llmsFullTxt(FACTS, FACTS_LABELS.en, [
    {
      title: "Schedule",
      url: "https://academorix.com/product/schedule",
      description: "One timetable.",
      text: ["Sessions, spaces and coaches.", "Waitlist"],
    },
    { title: "Empty", url: "https://academorix.com/empty", text: [] },
  ]);
  assert.ok(
    body.startsWith(llmsTxt(FACTS, FACTS_LABELS.en).trimEnd()),
    "the llms.txt text comes first",
  );
  assert.match(body, /\n# The pages in full\n/);
  assert.match(
    body,
    /## Schedule\n\nhttps:\/\/academorix\.com\/product\/schedule\n\nOne timetable\.\n\n- Sessions, spaces and coaches\.\n- Waitlist/,
  );
  assert.doesNotMatch(body, /## Empty/, "a page with no words is left out");
  assert.ok(body.endsWith("\n") && !body.endsWith("\n\n"));
});

test("the /llms-full.txt route is static, English, and leaves hidden and noindex pages out", () => {
  const route = read("../../src/app/llms-full.txt/route.ts");
  assert.match(route, /export const dynamic = "force-static"/);
  assert.match(route, /getSiteFacts\("en"\)/);
  assert.match(route, /!d\.seo\.noIndex && !isHiddenPath\(pathOf\(d\), hidden\)/);
  assert.match(route, /text\/plain; charset=utf-8/);
});

test("a feature marked Beta or Coming is never a plain fact in /llms-full.txt", () => {
  const sections = [
    {
      _type: "list",
      items: [
        { title: "Wallet passes", body: "Cards in the wallet.", status: "coming" },
        { title: "Reminders", body: "Drafted for you.", status: "beta" },
        { title: "Scheduling", body: "One timetable.", status: "shipped" },
        { title: "Attendance", body: "A register." },
      ],
    },
  ];
  assert.deepEqual(pageText(sections), [
    "Wallet passes (Coming)",
    "Cards in the wallet.",
    "Reminders (Beta)",
    "Drafted for you.",
    "Scheduling",
    "One timetable.",
    "Attendance",
    "A register.",
  ]);
  // A section-level status marks the section's first line.
  assert.deepEqual(pageText([{ title: "AI", body: "Briefs.", status: "beta" }]), [
    "AI (Beta)",
    "Briefs.",
  ]);
});
