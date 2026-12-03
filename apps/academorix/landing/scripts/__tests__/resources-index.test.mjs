/**
 * Guardrail for the resources clean-up (PAGE-TYPES section 6, "no thin pages", owner 15 Nov 2026):
 *
 * - one rule (`hubMode`) and one constant (`OWN_INDEX_MIN_ITEMS`, six) decide whether a library
 *   type has its own index page or is a shelf on `/resources`, and the snapshot follows it: the
 *   hub documents not served as a page are `noIndex` (out of the sitemap, `/llms.txt` and the
 *   facts page), the hub has a shelf anchored at each type's address, the menus link each type
 *   where it is listed;
 * - case studies and webinars are withdrawn (no page, no link; their addresses redirect
 *   permanently to `/resources`), their documents stay in the content model;
 * - the landing's own help index is gone: `/resources/help` and its entries redirect permanently
 *   to the Help Centre (apps/academorix/docs) and every "Help centre" menu link points there.
 *
 * Reads the local snapshot (what the seed imports into Sanity) and next.config.mjs.
 * Run: `node scripts/run-node-tests.mjs scripts/__tests__/resources-index.test.mjs`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const {
  COLLECTIONS,
  HELP_CENTRE_URL,
  OWN_INDEX_MIN_ITEMS,
  WITHDRAWN_COLLECTIONS,
  hubHref,
  hubMode,
  itemsOf,
  libraryPath,
} = await import(`${C}/collections.constant.ts`);
const { LOCAL_DOCS, LOCAL_NAVIGATION } = await import(`${C}/local.constant.ts`);
const { LOCAL_LIBRARY } = await import(`${C}/library/index.ts`);

const read = (p) => readFileSync(join(WEB, p), "utf8");
const SHELF_TYPES = ["blog", "guides", "templates", "changelog"];
const countOf = (c) => itemsOf(c, LOCAL_LIBRARY[COLLECTIONS[c].type].en).length;

test("the threshold: six or more published items make an index page, fewer a shelf", () => {
  assert.equal(OWN_INDEX_MIN_ITEMS, 6);
  for (const c of SHELF_TYPES) {
    assert.equal(hubMode(c, 0), "shelf");
    assert.equal(hubMode(c, OWN_INDEX_MIN_ITEMS - 1), "shelf");
    assert.equal(hubMode(c, OWN_INDEX_MIN_ITEMS), "index");
    assert.equal(hubMode(c, 40), "index");
    const hub = COLLECTIONS[c].hub;
    assert.equal(hubHref(c, OWN_INDEX_MIN_ITEMS - 1), `/resources#${hub}`);
    assert.equal(hubHref(c, OWN_INDEX_MIN_ITEMS), `/resources/${hub}`);
  }
});

test("case studies and webinars are withdrawn and help is the Help Centre, whatever their count", () => {
  assert.deepEqual([...WITHDRAWN_COLLECTIONS].sort(), ["caseStudies", "webinars"]);
  for (const c of WITHDRAWN_COLLECTIONS)
    for (const n of [0, 6, 50]) {
      assert.equal(hubMode(c, n), "withdrawn");
      assert.equal(hubHref(c, n), "/resources");
    }
  for (const n of [0, 6, 50]) {
    assert.equal(hubMode("help", n), "helpCentre");
    assert.equal(hubHref("help", n), HELP_CENTRE_URL);
  }
});

test("the Help Centre address is the one apps/academorix/docs is served at", () => {
  const docsSite = readFileSync(
    join(WEB, "..", "docs", "src", "functions", "site.function.ts"),
    "utf8",
  );
  assert.ok(
    docsSite.includes(`"${HELP_CENTRE_URL}"`),
    "apps/academorix/docs/src/functions/site.function.ts SITE_URL differs",
  );
});

test("withdrawn and help documents have no page here; their documents stay in the model", () => {
  for (const c of [...WITHDRAWN_COLLECTIONS, "help"]) assert.equal(COLLECTIONS[c].detail, false);
  for (const c of ["blog", "guides", "templates"]) assert.equal(COLLECTIONS[c].detail, true);
  for (const type of ["caseStudy", "webinar", "helpArticle"])
    assert.ok(type in LOCAL_LIBRARY, `${type} left the content model`);
  for (const w of LOCAL_LIBRARY.webinar.en) assert.equal(libraryPath(w), "/resources");
  for (const h of LOCAL_LIBRARY.helpArticle.en) assert.equal(libraryPath(h), HELP_CENTRE_URL);
});

test("only a hub served as a page is indexable; every hub document is kept", () => {
  const hubs = new Map(LOCAL_DOCS.resource.map((d) => [d.slug, d]));
  for (const [c, def] of Object.entries(COLLECTIONS)) {
    const doc = hubs.get(def.hub);
    assert.ok(doc, `the ${def.hub} hub document left the content model`);
    const served = hubMode(c, countOf(c)) === "index";
    assert.equal(!!doc.seo.noIndex, !served, `${def.hub}: noIndex should be ${!served}`);
  }
});

test("the hub lists each type below the threshold on a shelf at the address it redirects to", () => {
  const hub = LOCAL_DOCS.page.find((d) => d.slug === "resources");
  // The hub is a magazine: blog and guides are the "More to read" list (`libraryMore`, drawn by
  // hub.tsx with the hidden anchors #blog and #guides); templates and the latest releases are
  // shelves (`libraryShelf`; shelf.tsx adds a hidden anchor of the hub name when the section's
  // own anchor, a product-bar topic such as `whats-new`, differs).
  const shelves = hub.sections.filter((s) => s._type === "libraryShelf");
  assert.deepEqual(shelves.map((s) => s.collection).sort(), ["changelog", "templates"]);
  for (const s of shelves) assert.ok(s.anchor, `${s.collection} shelf has an anchor`);
  assert.ok(
    hub.sections.some((s) => s._type === "libraryMore"),
    "the hub lists blog and guides in its More to read section",
  );
  const hubTsx = read("src/components/land/sections/library/hub.tsx");
  for (const id of ["blog", "guides"])
    assert.ok(hubTsx.includes(`id="${id}"`), `hub.tsx draws the #${id} anchor`);
  const text = JSON.stringify(hub);
  assert.equal(/\/resources\/(case-studies|webinars|help)\b/.test(text), false);
  for (const c of SHELF_TYPES)
    if (hubMode(c, countOf(c)) !== "index")
      assert.equal(text.includes(`"/resources/${COLLECTIONS[c].hub}"`), false, c);
});

test("menus and the footer: no withdrawn type, each type where it is listed, help is outside", () => {
  const items = [
    ...LOCAL_NAVIGATION.menus.flatMap((m) => (m.groups ?? []).flatMap((g) => g.items)),
    ...LOCAL_NAVIGATION.footer.flatMap((c) => c.items),
    ...(LOCAL_NAVIGATION.footerLinks ?? []),
  ];
  const hrefs = items.map((i) => i.href);
  assert.equal(
    hrefs.some((h) => /^\/resources\/(case-studies|webinars|help)\b/.test(h)),
    false,
  );
  assert.equal(
    items.some((i) => /case stud|webinar/i.test(i.title)),
    false,
  );
  for (const c of SHELF_TYPES) assert.ok(hrefs.includes(hubHref(c, countOf(c))), c);
  const help = items.filter((i) => /help cent/i.test(i.title));
  assert.ok(help.length >= 2, "Help centre is in the Resources menu and the footer");
  for (const h of help) assert.equal(h.href, HELP_CENTRE_URL);
});

test("permanent redirects: withdrawn hubs to /resources, help to the Help Centre, every locale", async () => {
  const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
  const redirects = await config.redirects();
  const has = (source, destination) =>
    redirects.some((r) => r.source === source && r.destination === destination && r.permanent);
  for (const [l, lang] of [
    ["", "en"],
    ["/ar", "ar"],
    ["/ru", "ru"],
  ]) {
    for (const c of WITHDRAWN_COLLECTIONS) {
      const source = `${l}/resources/${COLLECTIONS[c].hub}/:path*`;
      assert.ok(has(source, `${l}/resources`), `missing ${source}`);
    }
    assert.ok(has(`${l}/resources/help/:path*`, `${HELP_CENTRE_URL}/${lang}`));
  }
});

test("the hub route decides from the content and the shelf is registered", () => {
  assert.match(read("src/app/[locale]/resources/[slug]/page.tsx"), /libraryHubRoute\(\)/);
  assert.match(read("src/app/[locale]/resources/[slug]/opengraph-image.tsx"), /servedHubParams/);
  const route = read("src/components/land/sections/library/hub-route.ts");
  assert.match(read("src/components/land/sections/library/hub-state.ts"), /hubMode\(/);
  assert.match(route, /hubState\(/);
  assert.match(route, /permanentRedirect\(/);
  assert.match(
    read("src/components/land/sections/library/index.tsx"),
    /libraryShelf: LibraryShelf/,
  );
});
