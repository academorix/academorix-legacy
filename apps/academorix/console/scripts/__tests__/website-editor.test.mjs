#!/usr/bin/env node
/*
 * The Website editor (plan sites-builder-2026-11-12 §3, §14 "Console"): its pure edits, undo /
 * redo, the preview address and message check, the publish outcome, and — read from the
 * sources — that the route is gated on `sites.builder`, that reordering works by keyboard with
 * announcements, and that the ••• menu and the right-click menu share one action list.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  addPage,
  addSection,
  changeCount,
  cleanPath,
  duplicateSection,
  findSection,
  freeId,
  moveSectionBy,
  moveSectionTo,
  movePage,
  previewMissing,
  previewUrl,
  publishOutcome,
  pushHistory,
  readPreviewMessage,
  redo,
  removePage,
  removeSection,
  sectionActions,
  sectionHeading,
  setSectionHidden,
  siteOrigin,
  startHistory,
  undo,
  updatePage,
  withText,
  COALESCE_MS,
  HISTORY_LIMIT,
} from "../../src/components/website/website-model.ts";

const doc = () => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "clean", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [
        { id: "hero", kind: "hero", title: { en: "Welcome" } },
        { id: "about", kind: "text", body: { en: "First line\nSecond" } },
        { id: "faq", kind: "faq", items: [{ question: { en: "Can we try?" }, answer: {} }] },
      ],
    },
    { id: "camps", path: "/camps", title: { en: "Camps" }, sections: [] },
  ],
  seo: {},
});

const ids = (d, page = 0) => d.pages[page].sections.map((s) => s.id);
const say = (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key);

test("withText sets one language and drops an emptied one", () => {
  assert.deepEqual(withText({ en: "Hi", ar: "مرحبا" }, "en", "Hello"), {
    en: "Hello",
    ar: "مرحبا",
  });
  assert.deepEqual(withText({ en: "Hi", ar: "مرحبا" }, "ar", ""), { en: "Hi" });
  assert.deepEqual(withText(undefined, "ru", ""), {});
});

test("a section's heading is its title, else the first line of its text or first item", () => {
  const d = doc();
  assert.equal(sectionHeading(d.pages[0].sections[0], "en"), "Welcome");
  assert.equal(sectionHeading(d.pages[0].sections[0], "ar"), "");
  assert.equal(sectionHeading(d.pages[0].sections[1], "en"), "First line");
  assert.equal(sectionHeading(d.pages[0].sections[2], "en"), "Can we try?");
});

test("new ids are unique across pages and sections, and valid", () => {
  const d = doc();
  const a = freeId(d, "hero");
  assert.equal(a, "hero-1");
  assert.match(freeId(d, "Very Long Prefix With Spaces!!"), /^[a-z0-9_-]{2,24}$/);
  d.pages[1].sections.push({ id: "hero-1", kind: "text", body: {} });
  assert.equal(freeId(d, "hero"), "hero-2");
});

test("a typed path keeps to the safe characters and starts with one slash", () => {
  assert.equal(cleanPath("About Us"), "/about-us");
  assert.equal(cleanPath("//camps//summer"), "/camps/summer");
  assert.equal(cleanPath("/über-camp?x=1"), "/ber-campx1");
  // Half-typed stays as typed: the save waits for the safety check instead.
  assert.equal(cleanPath("/about-"), "/about-");
});

test("pages: add, move, hide and remove; the home page is never removed or moved off /", () => {
  let d = doc();
  const r = addPage(d, 20);
  assert.ok(r);
  assert.equal(r.doc.pages.length, 3);
  assert.equal(r.doc.pages[2].path, "/page");
  assert.equal(addPage(d, 2), null);
  d = movePage(r.doc, r.pageId, -1);
  assert.deepEqual(
    d.pages.map((p) => p.id),
    ["home", r.pageId, "camps"],
  );
  assert.equal(removePage(d, "home"), d);
  assert.equal(removePage(d, "camps").pages.length, 2);
  const home = updatePage(d, "home", { path: "/x", hidden: true, title: { en: "Start" } }).pages[0];
  assert.equal(home.path, "/");
  assert.equal(home.hidden, undefined);
  assert.deepEqual(home.title, { en: "Start" });
});

test("sections: add after the selection, move, duplicate with a fresh id, hide, remove", () => {
  let d = doc();
  const added = addSection(d, "home", "numbers", "hero", 20);
  assert.ok(added);
  assert.deepEqual(ids(added.doc), ["hero", added.id, "about", "faq"]);
  assert.equal(addSection(d, "home", "numbers", null, 3), null);
  d = moveSectionBy(added.doc, "faq", -1);
  assert.deepEqual(ids(d), ["hero", added.id, "faq", "about"]);
  d = moveSectionTo(d, "about", 0);
  assert.deepEqual(ids(d), ["about", "hero", added.id, "faq"]);
  const dup = duplicateSection(d, "faq", 20);
  assert.ok(dup);
  assert.notEqual(dup.id, "faq");
  const copy = findSection(dup.doc, dup.id).section;
  assert.deepEqual({ ...copy, id: "faq" }, findSection(dup.doc, "faq").section);
  // A deep copy: editing the copy never changes the original.
  copy.items[0].question.en = "Changed";
  assert.equal(findSection(dup.doc, "faq").section.items[0].question.en, "Can we try?");
  // The anchor is not copied: two sections with one anchor would repeat an element id.
  const withAnchor = structuredClone(dup.doc);
  findSection(withAnchor, "faq").section.anchor = "questions";
  const again = duplicateSection(withAnchor, "faq", 20);
  assert.ok(again);
  assert.equal(findSection(again.doc, "faq").section.anchor, "questions");
  assert.equal("anchor" in findSection(again.doc, again.id).section, false);
  d = setSectionHidden(dup.doc, "hero", true);
  assert.equal(findSection(d, "hero").section.hidden, true);
  d = setSectionHidden(d, "hero", false);
  assert.equal("hidden" in findSection(d, "hero").section, false);
  d = removeSection(d, "hero");
  assert.equal(findSection(d, "hero"), null);
});

test("an edit that can't apply returns the same document (nothing pushed on the history)", () => {
  const d = doc();
  assert.equal(moveSectionTo(d, "missing", 1), d);
  assert.equal(removeSection(d, "missing"), d);
  const h = startHistory(d);
  assert.equal(pushHistory(h, d, null, 1), h);
});

test("undo / redo, with typing in one field kept as one step", () => {
  const d0 = doc();
  let h = startHistory(d0);
  const d1 = updatePage(d0, "camps", { title: { en: "C" } });
  const d2 = updatePage(d1, "camps", { title: { en: "Ca" } });
  h = pushHistory(h, d1, "page:camps", 1000);
  h = pushHistory(h, d2, "page:camps", 1000 + COALESCE_MS - 1);
  assert.equal(h.past.length, 1);
  assert.equal(h.present, d2);
  const d3 = removeSection(d2, "faq");
  h = pushHistory(h, d3, null, 5000);
  assert.equal(h.past.length, 2);
  h = undo(h);
  assert.equal(h.present, d2);
  h = undo(h);
  assert.equal(h.present, d0);
  assert.equal(undo(h), h);
  h = redo(h);
  assert.equal(h.present, d2);
  // A new edit clears what could be redone.
  h = pushHistory(h, d0, null, 9000);
  assert.equal(h.future.length, 0);
  assert.equal(redo(h), h);
});

test("the same field after a pause is a new step; the history keeps its limit", () => {
  let h = startHistory(doc());
  const a = updatePage(h.present, "camps", { title: { en: "A" } });
  const b = updatePage(a, "camps", { title: { en: "B" } });
  h = pushHistory(h, a, "page:camps", 0);
  h = pushHistory(h, b, "page:camps", COALESCE_MS + 1);
  assert.equal(h.past.length, 2);
  for (let i = 0; i < HISTORY_LIMIT + 10; i++)
    h = pushHistory(h, updatePage(h.present, "camps", { title: { en: String(i) } }), null, i);
  assert.equal(h.past.length, HISTORY_LIMIT);
});

test("the change count adds pages, sections and settings", () => {
  const c = {
    pages: { added: ["a"], removed: [], changed: ["b"] },
    sections: { added: ["x", "y"], removed: ["z"], changed: [] },
    settings: ["design"],
  };
  assert.equal(changeCount(c), 6);
});

test("the site origin: an explicit one wins, else https://<slug>.<apex>, never a bad host", () => {
  assert.equal(
    siteOrigin("elite", "sites.academorix.com", null),
    "https://elite.sites.academorix.com",
  );
  assert.equal(
    siteOrigin("elite", "sites.academorix.com", "http://localhost:8787/x"),
    "http://localhost:8787",
  );
  assert.equal(siteOrigin("elite", null, null), null);
  assert.equal(siteOrigin("ev il", "sites.academorix.com", null), null);
  assert.equal(siteOrigin("elite.evil.com", "sites.academorix.com", null), null);
  assert.equal(siteOrigin("elite", "sites.academorix.com", "not a url"), null);
});

test("staging's join apex frames <slug>-sites-staging.academorix.com, never .online (ACA-2171)", () => {
  const join = "-sites-staging.academorix.com";
  assert.equal(siteOrigin("elite", join, null), "https://elite-sites-staging.academorix.com");
  assert.equal(siteOrigin("elite.evil.com", join, null), null);
  assert.equal(siteOrigin("ev il", join, null), null);
  // One DNS label at most 63 characters: a slug that would overflow it has no origin.
  assert.equal(siteOrigin("a".repeat(50), join, null), null);
  assert.equal(siteOrigin("elite", "-", null), null);
  assert.equal(previewMissing("elite", join, null), null);
  assert.equal(previewMissing("elite", "-", null), "apex");
  // The explicit origin still wins; production's dotted apex is unchanged.
  assert.equal(siteOrigin("elite", join, "http://localhost:3010"), "http://localhost:3010");
  assert.equal(siteOrigin("elite", "academorix.site", null), "https://elite.academorix.site");
});

test("the preview address: language prefix except the default, the token as a path segment", () => {
  const o = "https://elite.sites.academorix.com";
  assert.equal(previewUrl(o, "tok", "en", "en", "/"), `${o}/~preview/tok`);
  assert.equal(previewUrl(o, "tok", "ar", "en", "/"), `${o}/ar/~preview/tok`);
  assert.equal(previewUrl(o, "tok", "ar", "en", "/camps"), `${o}/ar/~preview/tok/camps`);
  assert.equal(previewUrl(o, "a/b?c", "en", "en", "/camps/"), `${o}/~preview/a%2Fb%3Fc/camps`);
  // The R1 path rule on the Worker: ^/(?:(?:en|ar|ru)/)?~preview/
  for (const lang of ["en", "ar", "ru"])
    assert.match(
      new URL(previewUrl(o, "t", lang, "en", "/x")).pathname,
      /^\/(?:(?:en|ar|ru)\/)?~preview\//,
    );
});

test("preview messages: the exact origin, our shape, ids only", () => {
  const o = "https://elite.sites.academorix.com";
  const msg = (origin, data) => readPreviewMessage({ origin, data }, o);
  assert.deepEqual(msg(o, { source: "academorix-preview", type: "ready" }), {
    source: "academorix-preview",
    type: "ready",
  });
  assert.deepEqual(msg(o, { source: "academorix-preview", type: "select", sectionId: "hero-1" }), {
    source: "academorix-preview",
    type: "select",
    sectionId: "hero-1",
  });
  // Escape pressed inside the frame: only the type travels, and only from the exact origin.
  assert.deepEqual(msg(o, { source: "academorix-preview", type: "academorix:escape", key: "x" }), {
    source: "academorix-preview",
    type: "academorix:escape",
  });
  assert.equal(
    msg("https://evil.example", { source: "academorix-preview", type: "academorix:escape" }),
    null,
  );
  assert.equal(msg(o, { source: "other", type: "academorix:escape" }), null);
  assert.equal(msg("https://evil.example", { source: "academorix-preview", type: "ready" }), null);
  assert.equal(msg(`${o}.evil.example`, { source: "academorix-preview", type: "ready" }), null);
  assert.equal(msg(o, { source: "other", type: "ready" }), null);
  assert.equal(msg(o, { source: "academorix-preview", type: "select", sectionId: "<img>" }), null);
  assert.equal(msg(o, "ready"), null);
  assert.equal(msg(o, null), null);
});

test("row actions: moves only where possible, Remove last as danger", () => {
  const s = { id: "a", kind: "text", body: {} };
  assert.deepEqual(
    sectionActions(s, 0, 3, (a) => a).map((a) => a.id),
    ["down", "duplicate", "hide", "remove"],
  );
  assert.deepEqual(
    sectionActions({ ...s, hidden: true }, 2, 3, (a) => a).map((a) => a.id),
    ["up", "duplicate", "show", "remove"],
  );
  const last = sectionActions(s, 1, 3, (a) => a).at(-1);
  assert.equal(last.id, "remove");
  assert.equal(last.tone, "danger");
});

test("publish outcome: each half reported, the half state named", () => {
  assert.deepEqual(publishOutcome({ site: "ok", brand: "skipped" }, say), {
    tone: "success",
    message: "console.website.publish.done",
  });
  assert.deepEqual(publishOutcome({ site: "ok", brand: "ok" }, say), {
    tone: "success",
    message: "console.website.publish.doneWithBrand",
  });
  const half = publishOutcome({ site: { error: "pages[0]: add a home page" }, brand: "ok" }, say);
  assert.equal(half.tone, "warning");
  assert.match(half.message, /siteFailedBrandDone/);
  assert.match(half.message, /add a home page/);
  const none = publishOutcome(
    { site: { error: "Not published" }, brand: { error: "Plan doesn't include branding" } },
    say,
  );
  assert.equal(none.tone, "danger");
  assert.match(none.message, /siteFailed /);
});

// --- read from the sources ------------------------------------------------------------------

const src = (p) =>
  readFileSync(new URL(`../../src/components/website/${p}`, import.meta.url), "utf8");

test("flag off: the route asks for nothing and shows the 'not available' state", () => {
  const route = src("website-route.tsx");
  assert.match(route, /useFlag\("sites\.builder"\)/);
  assert.match(route, /useSiteEditorV2\(\{ enabled: on \}\)/);
  // The off state is returned before anything else renders.
  assert.ok(route.indexOf("if (!on)") < route.indexOf("<WebsiteEditor"));
  const router = readFileSync(new URL("../../src/app/router.tsx", import.meta.url), "utf8");
  assert.match(router, /path: "website"/);
  assert.match(router, /@\/components\/website\/website-route/);
});

test("reordering works by keyboard, with announcements in the console's language", () => {
  const list = src("section-list.tsx");
  assert.match(
    list,
    /useSensor\(KeyboardSensor, \{ coordinateGetter: sortableKeyboardCoordinates \}\)/,
  );
  assert.match(list, /screenReaderInstructions/);
  for (const k of ["onDragStart", "onDragOver", "onDragEnd", "onDragCancel"])
    assert.match(list, new RegExp(`${k}:`));
  assert.match(list, /console\.website\.dnd\.instructions/);
});

test("the ••• menu and the right-click menu offer the same actions", () => {
  const list = src("section-list.tsx");
  // Both read the one list.
  assert.equal(list.match(/sectionActions\(/g)?.length, 2);
  assert.match(list, /<ContextMenu getMenu=\{getMenu\}>/);
});

test("autosave: debounced at 800 ms, safety-checked, conflict handed over, no loop on refusal", () => {
  const draft = src("use-website-draft.ts");
  assert.match(draft, /AUTOSAVE_MS = 800/);
  assert.match(draft, /siteSafetyProblems\(doc\)/);
  assert.match(draft, /SITE_V2_LIMITS\.documentBytes/);
  assert.match(draft, /isApiError\(error, "aborted"\)/);
  assert.match(draft, /if \(doc === refused\.current\) return;/);
  // After a conflict this copy sends nothing more (no second refusal, no second reload).
  assert.match(draft, /conflicted\.current = true;\s*conflict\.current\(\);/);
  // The same three guards also stop while saves are paused (Back to classic).
  assert.equal(draft.match(/if \(conflicted\.current \|\| paused\.current\) return;/g)?.length, 3);
});

test("Publish lists the switch to the new design only for a live classic site", () => {
  assert.match(
    src("publish-dialog.tsx"),
    /const newDesign = !!view\.published && view\.renderer !== "v2";/,
  );
});

test("no screen in the editor calls fetch or imports the fixture adapter", () => {
  for (const f of [
    "editor.tsx",
    "website-route.tsx",
    "preview-frame.tsx",
    "settings-drawer.tsx",
    "publish-dialog.tsx",
    "section-forms.tsx",
  ]) {
    const s = src(f);
    assert.doesNotMatch(s, /\bfetch\(/, f);
    assert.doesNotMatch(s, /fixture/i, f);
  }
});
