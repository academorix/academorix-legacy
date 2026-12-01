#!/usr/bin/env node
/*
 * Website co-editing, the console's side (plan sites-builder-2026-11-12 §18, Stage 3b): where a
 * member's work stands on the shared live draft, the section markers, the per-editor id tag, and —
 * read from the sources — that with `sites.coedit` off the editor is 3a's, unchanged (autosave,
 * no `/website/sync`).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  canEditShared,
  newIdTag,
  sectionEditors,
  sharedStatus,
} from "../../src/components/website/coedit-model.ts";
import {
  addPage,
  addSection,
  duplicateSection,
  freeId,
} from "../../src/components/website/website-model.ts";

const web = (p) =>
  readFileSync(new URL(`../../src/components/website/${p}`, import.meta.url), "utf8");
const repo = (p) => readFileSync(new URL(`../../../../../${p}`, import.meta.url), "utf8");

const live = { status: "live", synced: true, error: null, refused: null };
const base = {
  state: live,
  ownClock: 0,
  savedClock: 0,
  localProblem: null,
  bytes: 10,
  maxBytes: 100,
};

// --- where this member's work stands ------------------------------------------------------------

test("saved means every edit made here is in the stored draft", () => {
  assert.deepEqual(sharedStatus(base), { kind: "saved" });
  assert.deepEqual(sharedStatus({ ...base, ownClock: 5, savedClock: 4 }), { kind: "saving" });
  assert.deepEqual(sharedStatus({ ...base, ownClock: 5, savedClock: 5 }), { kind: "saved" });
  // Another member's snapshot that already holds our edits counts too.
  assert.deepEqual(sharedStatus({ ...base, ownClock: 5, savedClock: 9 }), { kind: "saved" });
});

test("not connected, reconnecting and closed come first, and pause editing", () => {
  const closed = sharedStatus({ ...base, state: { ...live, status: "unavailable" } });
  const refusedOpen = sharedStatus({ ...base, state: { ...live, error: "not_found" } });
  const again = sharedStatus({ ...base, state: { ...live, status: "reconnecting" } });
  const first = sharedStatus({ ...base, state: { ...live, synced: false, status: "connecting" } });
  const none = sharedStatus({ ...base, state: null });
  assert.deepEqual(closed, { kind: "closed" });
  assert.deepEqual(refusedOpen, { kind: "closed" });
  assert.deepEqual(again, { kind: "reconnecting" });
  assert.deepEqual(first, { kind: "connecting" });
  assert.deepEqual(none, { kind: "connecting" });
  for (const s of [closed, again, first, none]) assert.equal(canEditShared(s), false);
  assert.equal(canEditShared(sharedStatus(base)), true);
  assert.equal(canEditShared(sharedStatus({ ...base, localProblem: "x" })), true);
});

test("the size cap and the local safety check are shown before the server's refusal", () => {
  const refused = { code: "invalid_argument", problem: "pages[0]: path must look like /programs" };
  const s = { ...base, state: { ...live, refused } };
  assert.deepEqual(sharedStatus({ ...s, bytes: 101 }), { kind: "tooLarge", bytes: 101 });
  assert.deepEqual(sharedStatus({ ...s, localProblem: "header.button: not a link" }), {
    kind: "invalid",
    problem: "header.button: not a link",
  });
  assert.deepEqual(sharedStatus(s), { kind: "refused", ...refused });
});

// --- section markers and ids ----------------------------------------------------------------------

test("a section's markers name each other member on it once", () => {
  const peers = [
    { key: "k1", userId: "usr_sara", name: "Sara", colour: 1, selection: ["hero"] },
    { key: "k2", userId: "usr_sara", name: "Sara", colour: 1, selection: ["hero"] },
    { key: "k3", userId: "usr_nour", name: "Nour", colour: 2, selection: ["faq"] },
    { key: "k4", userId: "usr_omar", name: "Omar", colour: 3, selection: [] },
  ];
  assert.deepEqual(
    sectionEditors(peers, "hero").map((p) => p.name),
    ["Sara"],
  );
  assert.deepEqual(
    sectionEditors(peers, "faq").map((p) => p.name),
    ["Nour"],
  );
  assert.deepEqual(sectionEditors(peers, "about"), []);
});

const doc = () => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "clean", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    { id: "home", path: "/", title: { en: "Home" }, sections: [{ id: "hero-1", kind: "hero" }] },
  ],
  seo: {},
});

test("with an editor's tag, new ids can't collide with another editor's (§18.2)", () => {
  const tag = newIdTag(() => 0.5);
  assert.match(tag, /^[a-z0-9]{4}$/);
  assert.match(newIdTag(), /^[a-z0-9]{4}$/);
  const d = doc();
  // 3a: unchanged.
  assert.equal(freeId(d, "hero"), "hero-2");
  // 3b: `<kind>-<tag><n>`, always a valid id (≤ 24 characters).
  assert.equal(freeId(d, "hero", "ka1z"), "hero-ka1z1");
  const long = freeId(d, "a-very-long-section-kind-name", "zzzz");
  assert.ok(/^[a-z0-9_-]{2,24}$/.test(long), long);
  assert.notEqual(freeId(d, "faq", "aaaa"), freeId(d, "faq", "bbbb"));
  const added = addSection(d, "home", "faq", null, 20, "ab12");
  assert.equal(added.id, "faq-ab121");
  assert.equal(addPage(d, 20, "ab12").pageId, "page-ab121");
  assert.equal(duplicateSection(d, "hero-1", 20, "ab12").id, "hero-ab121");
  assert.equal(addPage(d, 20).pageId, "page-1");
});

test("a new id never reuses one the shared document still holds (an orphaned section)", () => {
  const d = doc();
  const taken = new Set(["faq-ab121", "page-ab121", "hero-ab121"]);
  // Without the set the first id is free; with it the next one is picked.
  assert.equal(freeId(d, "faq", "ab12"), "faq-ab121");
  assert.equal(freeId(d, "faq", "ab12", taken), "faq-ab122");
  assert.equal(addSection(d, "home", "faq", null, 20, "ab12", taken).id, "faq-ab122");
  assert.equal(addPage(d, 20, "ab12", taken).pageId, "page-ab122");
  assert.equal(duplicateSection(d, "hero-1", 20, "ab12", taken).id, "hero-ab122");
});

test("page, section and duplicate start from the latest draft, inside the edit (finding 11)", () => {
  // The rendered copy is one edit behind: another member's section landed since.
  const rendered = doc();
  const latest = addSection(rendered, "home", "faq", null, 20, "zz99").doc;
  const mine = addSection(latest, "home", "faq", null, 20, "ab12");
  assert.equal(mine.doc.pages[0].sections.length, 3);
  // The editor reads the latest draft, so the other member's section is kept.
  const editor = web("editor.tsx");
  assert.match(editor, /addSection\(\s*draft\.latest\(\),/);
  assert.match(
    editor,
    /addPage\(draft\.latest\(\), SITE_LIMITS\.pages, idTag, draft\.shared\?\.takenIds\(\)\)/,
  );
  assert.match(editor, /duplicateSection\(\s*draft\.latest\(\),/);
  assert.doesNotMatch(editor, /(addSection|addPage|duplicateSection)\(doc,/);
  const shared = web("use-shared-website-draft.ts");
  assert.match(shared, /siteKeys\(sessionRef\.current\.doc\)/);
  assert.match(shared, /const latest = useCallback\(\(\) => docRef\.current, \[\]\);/);
});

test("a refused update says so once, and a closed draft reloads into the right mode (findings 2, 8)", () => {
  const editor = web("editor.tsx");
  assert.match(editor, /notify\.warning\(t\("console\.website\.coedit\.lostChange"\)\);/);
  assert.match(editor, /onClosed=\{props\.onClosed \?\? props\.onConflict\}/);
  const route = web("website-route.tsx");
  assert.match(route, /useRefreshMemberConfig/);
  assert.match(route, /onClosed=\{onClosed\}/);
  // Not the conflict banner: neutral words, and the flags are read again before remounting.
  const at = route.indexOf("const onClosed");
  const body = route.slice(at, route.indexOf("return (", at));
  assert.ok(body.indexOf("refreshConfig()") < body.indexOf("q.refetch()"));
  assert.match(body, /setConflict\(false\);/);
  assert.match(body, /setReopened\(true\);/);
  assert.match(route, /console\.website\.coedit\.reloaded/);
  const hooks = repo("packages/academorix/api/src/core/react/collaboration.tsx");
  assert.match(hooks, /if \(next\.lostChange\) setLost\(next\.lostChange\);/);
  for (const l of ["en", "ar", "ru"]) {
    const json = JSON.parse(repo(`packages/figentra/i18n/assets/lang/${l}.json`));
    for (const k of ["lostChange", "reloaded"])
      assert.ok(json[`console.website.coedit.${k}`], `${l} ${k}`);
  }
});

// --- flag off: 3a, unchanged (§18.5) --------------------------------------------------------------

test("the route binds the shared draft only with sites.coedit, and keeps 3a's key otherwise", () => {
  const route = web("website-route.tsx");
  assert.match(route, /const coedit = useSiteCoeditEnabled\(\);/);
  assert.match(route, /coedit=\{coedit\}/);
  assert.match(route, /key=\{coedit \? `shared:\$\{generation\}` : generation\}/);
  const hooks = repo("packages/academorix/api/src/core/react/collaboration.tsx");
  assert.match(hooks, /const builder = useFlag\("sites\.builder"\);/);
  assert.match(hooks, /const coedit = useFlag\("sites\.coedit"\);/);
  assert.match(hooks, /return builder && coedit && !!c\.realtime;/);
});

test("with the flag off the editor is 3a's: autosave, and never /website/sync", () => {
  const editor = web("editor.tsx");
  assert.match(
    editor,
    /return props\.coedit \? <SharedWebsiteEditor \{\.\.\.props\} \/> : <LocalWebsiteEditor \{\.\.\.props\} \/>;/,
  );
  const local = editor.slice(
    editor.indexOf("function LocalWebsiteEditor"),
    editor.indexOf("function SharedWebsiteEditor"),
  );
  assert.match(local, /useWebsiteDraft\(props\.view, props\.onConflict\)/);
  assert.doesNotMatch(local, /useSharedWebsiteDraft|siteDoc|useSiteLiveDoc/);
  // The autosave hook knows nothing of the shared draft.
  const autosave = web("use-website-draft.ts");
  assert.doesNotMatch(autosave, /collaboration|siteDoc|useSiteLiveDoc|website\/sync/);
  // Only the shared hook opens the stream.
  assert.match(web("use-shared-website-draft.ts"), /useSiteLiveDoc\(true\)/);
  assert.match(repo("packages/academorix/api/src/core/http/realtime.ts"), /"\/website\/sync"/);
});

// Day 1, everything on (owner, 15 Nov): the default was off everywhere until then.
test("sites.coedit is on everywhere by default and tenant-overridable", () => {
  const flags = repo("packages/academorix/api/src/core/flags.ts");
  const at = flags.indexOf('"sites.coedit": {');
  assert.ok(at > 0);
  const def = flags.slice(at, flags.indexOf("},\n", flags.indexOf("default:", at)) + 200);
  assert.match(def, /default: \{ development: true, staging: true, production: true \}/);
  assert.match(def, /tenantOverridable: true/);
});

test("no new file calls fetch or imports the fixture adapter", () => {
  for (const f of [
    "use-shared-website-draft.ts",
    "coedit-model.ts",
    "coedit-context.tsx",
    "site-presence.tsx",
  ]) {
    const s = web(f);
    assert.doesNotMatch(s, /\bfetch\(/, f);
    assert.doesNotMatch(s, /fixture/i, f);
  }
});

test("a read-only academy gets a read-only shared editor (the server's canEdit, review M2)", () => {
  const src = readFileSync(
    new URL("../../src/components/website/use-shared-website-draft.ts", import.meta.url),
    "utf8",
  );
  assert.match(src, /const editable = canEditShared\(shared\) && state\?\.canEdit === true;/);
});

test("a site session whose chunk failed to load is closed, never saved or editable (ACA-2931)", () => {
  // useSiteLiveDoc's state when the lazy doc-session import is rejected (collaboration.tsx).
  const failed = {
    status: "unavailable",
    synced: false,
    error: "load_failed",
    refused: null,
  };
  const status = sharedStatus({ ...base, state: failed });
  assert.deepEqual(status, { kind: "closed" });
  assert.equal(canEditShared(status), false);
  // No session at all reads "connecting": also not saved, also not editable.
  const none = sharedStatus({ ...base, state: null });
  assert.equal(none.kind, "connecting");
  assert.equal(canEditShared(none), false);
});
