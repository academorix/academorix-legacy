#!/usr/bin/env node
/*
 * A refused Publish says a plain sentence, never the server's raw text (owner, 16 Nov): every
 * problem the publish check can name (`siteV2Problems` with `complete: true`) and every error code
 * the publish endpoint answers is classified, has a sentence in en, ar and ru, and says where to
 * go to fix it. The Beta refusal carries the languages the server named, so the editor can open the
 * Beta question for them.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { siteV2Problems } from "../../../../../packages/academorix/domain/src/index.ts";
import {
  REFUSAL_CODES,
  classifyPublishRefusal,
  placeOf,
  problemCode,
} from "../../src/components/website/publish-refusal.ts";

const catalog = (l) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../packages/figentra/i18n/assets/lang/${l}.json`, import.meta.url),
      "utf8",
    ),
  );

const text = (en) => ({ en });
const doc = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "bold", mode: "system" },
  header: { links: [] },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: text("Home"),
      sections: [
        { id: "hero1", kind: "hero", title: text("Hi") },
        { id: "faq1", kind: "faq", items: [] },
      ],
    },
    { id: "about", path: "/about", title: text("About"), sections: [] },
  ],
};

test("every sentence the publish check can say becomes a code with a place", () => {
  const cases = [
    ["pages[0].sections[0].title: write it", "write_it", "section", null],
    ["pages[0].sections[0].title: write it in ar", "write_in", "section", "ar"],
    ["pages[0].sections[0].title: write it in zh-Hans", "write_in", "section", "zh-Hans"],
    ["pages[0].sections[1].items[0].href: no page at /nowhere", "no_page", "section", "/nowhere"],
    ["header.links[1]: no page at /x", "no_page", "frame", "/x"],
    ["pages[0].sections[1].items: add an item", "add_item", "section", null],
    ["pages[0].sections[0].image: add a picture", "add_picture", "section", null],
    ["pages[0].sections[0].button: add a link", "add_link", "section", null],
    ["pages[0].sections[0]: add an email, phone or address", "add_contact", "section", null],
    ["pages[0].sections[0].date: choose the day", "choose_day", "section", null],
    ["pages[0].sections[0]: choose a PDF", "choose_pdf", "section", null],
    [
      "pages[0].sections[0].permission: confirm you have permission to show it",
      "permission",
      "section",
      null,
    ],
    [
      "pages[0].sections[0]: turn on a badge or the QR code, families need a way to get the app",
      "app_switches",
      "section",
      null,
    ],
    ["pages: add a home page (/)", "home_page", null, null],
    ["announcement.text: write it", "write_it", "frame", null],
    ["pages[1].title: write it", "write_it", "page", null],
    ["pages[0].sections[0].weird: something new", "other", "section", null],
  ];
  for (const [problem, code, place, value] of cases) {
    const r = classifyPublishRefusal(
      {
        code: "failed_precondition",
        errorCode: "marketing_site_not_allowed_now",
        message: problem,
        extra: { problems: [problem, "x: write it"] },
      },
      doc,
    );
    assert.equal(r.key, `console.website.publish.refusal.${code}`, problem);
    assert.equal(r.place?.type ?? null, place, problem);
    assert.equal(r.value, value, problem);
    assert.equal(r.more, 1);
    assert.equal(r.action?.type ?? null, place ? "place" : null, problem);
  }
});

test("the problems the real check returns for an unfinished site are all classified (none is raw)", () => {
  const bare = {
    ...doc,
    announcement: { text: {}, link: null },
    pages: [
      {
        id: "home",
        path: "/",
        title: {},
        sections: [
          { id: "hero1", kind: "hero", title: {} },
          { id: "faq1", kind: "faq", items: [] },
          { id: "tx1", kind: "text", body: text("") },
        ],
      },
    ],
  };
  const problems = siteV2Problems(bare, { complete: true });
  const saveOnly = siteV2Problems(bare, { complete: false });
  const publishOnly = problems.filter((p) => !saveOnly.includes(p));
  assert.ok(publishOnly.length > 0);
  for (const p of publishOnly) {
    const { code } = problemCode(p);
    assert.notEqual(code, "other", `no code for the publish-only problem: ${p}`);
  }
});

test("the publish endpoint's error codes each have a sentence and a place to fix", () => {
  const code = (errorCode, extra = {}, message = "") =>
    classifyPublishRefusal({ code: "failed_precondition", errorCode, message, extra }, doc);
  assert.deepEqual(
    code("marketing_site_beta_language_not_confirmed", { betaLanguages: ["fr", "de", "nope"] })
      .action,
    { type: "beta", locales: ["fr", "de"] },
  );
  assert.equal(
    code("marketing_site_beta_language_not_confirmed", {}).key.endsWith(".beta_any"),
    true,
  );
  assert.deepEqual(code("marketing_privacy_policy_required").action, { type: "policies" });
  assert.equal(
    code("marketing_save_website_before_publishing_it").key.endsWith(".save_first"),
    true,
  );
  assert.equal(code("marketing_website_editor_is_not_available").key.endsWith(".editor_off"), true);
  assert.equal(
    code("marketing_only_pricing_or_finance_staff_show_fees").key.endsWith(".fees"),
    true,
  );
  const rec = code(
    "marketing_you_cannot_choose_that_record",
    {},
    "pages[0].sections[1].items[0]: you can't choose that record",
  );
  assert.equal(rec.key.endsWith(".record"), true);
  assert.deepEqual(rec.action, {
    type: "place",
    place: { type: "section", pageId: "home", sectionId: "faq1" },
  });
  // The staff declaration: the message names the first Coaches section that lists staff.
  const decl = code(
    "marketing_staff_declaration_required",
    {},
    "pages[0].sections[1]: confirm that only staff aged 18 or over are shown",
  );
  assert.equal(decl.kind, "staff_declaration");
  assert.equal(decl.key.endsWith(".staff_declaration"), true);
  assert.deepEqual(decl.action, {
    type: "place",
    place: { type: "section", pageId: "home", sectionId: "faq1" },
  });
  for (const [msg, key] of [
    ["pages[0].sections[1].camps[0]: this camp is no longer sold. Remove it to save.", "camp_gone"],
    ["pages[0].sections[1].offers[0]: this offer has ended. Remove it to save.", "offer_ended"],
    ["pages[0].sections[1].offers[0]: this offer is switched off. Remove it to save.", "offer_off"],
  ])
    assert.equal(
      code("marketing_that_offer_cannot_be_shown", {}, msg).key.endsWith(`.${key}`),
      true,
      key,
    );
  // A version conflict is the editor's own banner, so it is "changed" (no sentence of its own here).
  assert.equal(
    classifyPublishRefusal(
      { code: "aborted", errorCode: "marketing_website_changed_reload_and_try_again" },
      doc,
    ).kind,
    "changed",
  );
  // Without a stable code: the contract code alone.
  assert.equal(
    classifyPublishRefusal({ code: "permission_denied" }, doc).key.endsWith(".denied"),
    true,
  );
  // Anything else is the generic error toast's.
  assert.equal(classifyPublishRefusal({ code: "unavailable" }, doc), null);
  assert.equal(classifyPublishRefusal(null, doc), null);
});

test("a path names its place, and a position that is not in the draft names none", () => {
  assert.deepEqual(placeOf("pages[0].sections[1].items[3].label", doc), {
    place: { type: "section", pageId: "home", sectionId: "faq1" },
    field: "label",
  });
  assert.equal(placeOf("pages[9].sections[0].title", doc).place, null);
  assert.deepEqual(placeOf("seo.title", doc).place, { type: "frame", part: "seo" });
  assert.deepEqual(placeOf("footer.links[0]", doc).place, { type: "frame", part: "footer" });
  assert.equal(placeOf("locales", doc).place, null);
});

test("every sentence exists in en, ar and ru, with the same placeholders, and none repeats the server's text", () => {
  for (const l of ["en", "ar", "ru"]) {
    const c = catalog(l);
    for (const k of REFUSAL_CODES)
      assert.ok(c[`console.website.publish.refusal.${k}`], `${l} ${k}`);
    for (const k of ["here", "more", "openPolicies", "openSettings"])
      assert.ok(c[`console.website.publish.refusal.${k}`], `${l} ${k}`);
  }
  const en = catalog("en");
  const holes = (s) =>
    [...s.matchAll(/\{(\w+)[,}]/g)]
      .map((m) => m[1])
      .sort()
      .join();
  for (const l of ["ar", "ru"]) {
    const c = catalog(l);
    for (const k of REFUSAL_CODES) {
      const key = `console.website.publish.refusal.${k}`;
      assert.equal(holes(c[key]), holes(en[key]), `${l} ${k} placeholders`);
    }
  }
  // The raw detail sentence is gone.
  assert.equal("console.website.publish.error.detail" in en, false);
});
