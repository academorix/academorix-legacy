/*
 * The landing round 7b of 28 Nov (CTO, ACA-2527, product truth): every live / Coming label on a
 * capability page (/product/<slug>) and on its product bar comes from the catalogues the add-on store
 * reads: the price book's launch state (`isAddOnComing`, `ADD_ONS[id].launchState`) and the
 * integrations directory (components/land/sections/integrations/catalogue.ts). A part that is not
 * live never reads Live, and no chip is typed by hand where a catalogue decides.
 *
 * The flips are real: the page builders take copies of the catalogues (lib/marketing/part-state.ts
 * `Catalogues`), so a copy of the price book with one launch state changed must change that chip, and
 * only that one. The ACA-2668 sweep (addon-coming-sweep.test.mjs) still walks every landing document
 * for an add-on off sale; this file pins where the capability pages read their state.
 *
 * CTO rulings of 28 Nov: the Marketing "Works with" partners are the directory's ad providers
 * (`adsProviders`, pinned in land-round3.test.mjs 7), and every chip on the Marketing checklist comes
 * from `CHECKLIST_ROWS` (section 5): "Reviews inbox and reply drafts" and "Search visibility" are
 * Coming because no service code backs them, and a chip on a row the table does not hold fails.
 *
 * Run: `node scripts/run-node-tests.mjs scripts/land-round7b.test.mjs`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const { ADD_ONS } = await import("../../../packages/academorix/domain/src/pricing-catalogue.ts");
const { INTEGRATION_DIRECTORY } =
  await import("../components/land/sections/integrations/catalogue.ts");
const { CHECKLIST_ROWS, CODE_CATALOGUES, PAGE_PARTS, adsProviders, partComing, topicComing } =
  await import("../lib/marketing/part-state.ts");
const { marketingPage, priceTable, integration } =
  await import("../lib/marketing/content/docs/land/tours-grow.ts");
const { NOT_ON_SALE } = await import("../lib/marketing/content/docs/land/addons-prices.ts");
const { LOCAL_DOCS, LOCAL_NAVIGATION } = await import("../lib/marketing/content/local.ts");

const MARKETING = "/product/marketing";

/** A copy of the price book with one add-on's launch state changed. */
const bookWith = (book, id, launchState) => ({ ...book, [id]: { ...book[id], launchState } });
/** A copy of the integrations directory with one provider's state changed. */
const directoryWith = (directory, name, status) =>
  directory.map((e) => (e.name === name ? { ...e, status } : e));
const opposite = (id) => (ADD_ONS[id].launchState === "live" ? "soon" : "live");

/** Every object node of a document. */
function* nodes(value) {
  if (Array.isArray(value)) for (const v of value) yield* nodes(v);
  else if (value && typeof value === "object") {
    yield value;
    for (const v of Object.values(value)) yield* nodes(v);
  }
}

/** Every provider tile of a document: an object with a name in a `tiles` or `providers` list. */
function tiles(doc) {
  const out = [];
  for (const n of nodes(doc))
    for (const key of ["tiles", "providers"])
      if (Array.isArray(n[key]))
        for (const t of n[key]) if (t && typeof t.name === "string") out.push({ tile: t, in: n });
  return out;
}

/**
 * The Marketing page's labelled nodes of each part: the figures, the checklist items and the Ads
 * list, by their words (the words stay; only the chip may change).
 */
const PART_OF_WORDS = {
  "Social posting and numbers": "social",
  "Posting to your social channels from Academorix": "social",
  "The Ads app": "ads",
  "The Ads app and hashed audiences": "ads",
  "Website and sign-up analytics": "website-analytics",
};
function partNodes(page) {
  const out = { social: [], ads: [], "website-analytics": [] };
  for (const n of nodes(page)) {
    const words = n.title ?? n.text;
    if (typeof words === "string" && PART_OF_WORDS[words] && (n.shot || "text" in n))
      out[PART_OF_WORDS[words]].push(n);
    if (n._type === "growList" && n.anchor === "ads") out.ads.push(n);
  }
  return out;
}

/** Asserts each part's nodes carry the chip its catalogue state asks for. */
function assertChips(page, expected, why) {
  const found = partNodes(page);
  for (const [part, coming] of Object.entries(expected)) {
    assert.ok(found[part].length >= 2, `${part}: labelled at least twice on the page`);
    for (const n of found[part])
      assert.equal(
        n.status,
        coming ? "coming" : undefined,
        `${why}: "${n.title ?? n.text ?? n.anchor}" (${part}) is ${coming ? "Coming" : "live, no chip"}`,
      );
  }
}

describe("1 · Marketing reads Social, Ads and Website analytics from the catalogues", () => {
  it("today all three are Coming, each from its own source", () => {
    const parts = PAGE_PARTS[MARKETING];
    assert.deepEqual(Object.keys(parts).sort(), ["ads", "social", "website-analytics"]);
    assert.equal(parts.ads.addOn, "ads_connector");
    assert.equal(parts.social.addOn, "ads_connector");
    assert.deepEqual(parts.social.providers, ["Meta", "TikTok"]);
    assert.ok(parts["website-analytics"].notBuilt, "website analytics says what is not built");
    assertChips(
      marketingPage(),
      { social: true, ads: true, "website-analytics": true },
      "the code catalogues",
    );
  });

  it("flipping the Ads connector to live in a copy of the price book takes the Ads chips off, only those", () => {
    const cat = {
      addOns: bookWith(ADD_ONS, "ads_connector", "live"),
      directory: INTEGRATION_DIRECTORY,
    };
    const page = marketingPage(cat);
    // Social still waits for a live provider (Meta and TikTok are Coming in the directory).
    assertChips(
      page,
      { social: true, ads: false, "website-analytics": true },
      "Ads connector live",
    );
    const ads = partNodes(page).ads.find((n) => n._type === "growList");
    assert.equal(ads.lede, undefined, "no Coming sentence on a live Ads list");
    const figure = partNodes(page).ads.find((n) => n.shot);
    assert.doesNotMatch(figure.body, /Coming|no date/, "the live Ads figure says what it does");
  });

  it("Social goes live only with the Ads connector and one of its providers live", () => {
    const live = bookWith(ADD_ONS, "ads_connector", "live");
    const metaLive = directoryWith(INTEGRATION_DIRECTORY, "Meta", "live");
    assertChips(
      marketingPage({ addOns: live, directory: metaLive }),
      { social: false, ads: false, "website-analytics": true },
      "Ads connector and Meta live",
    );
    assertChips(
      marketingPage({ addOns: ADD_ONS, directory: metaLive }),
      { social: true, ads: true, "website-analytics": true },
      "Meta live, the Ads connector still Coming",
    );
  });

  it("Website analytics is not built: Coming whatever the catalogues say", () => {
    const allLive = Object.fromEntries(
      Object.entries(ADD_ONS).map(([id, d]) => [id, { ...d, launchState: "live" }]),
    );
    const everyProvider = INTEGRATION_DIRECTORY.map((e) => ({ ...e, status: "live" }));
    assert.equal(
      partComing(PAGE_PARTS[MARKETING]["website-analytics"], {
        addOns: allLive,
        directory: everyProvider,
      }),
      true,
    );
  });

  it("the provider tiles sit under their directory state: Works with live, Coming the rest", () => {
    const hero = marketingPage().sections.find((s) => s._type === "growHero");
    for (const g of hero.works) {
      for (const t of g.tiles) {
        const entry = INTEGRATION_DIRECTORY.find((e) => e.name === t.name);
        assert.ok(entry, `${t.name} is in the integrations directory`);
        assert.equal(
          Boolean(t.coming),
          entry.status === "coming",
          `${t.name}: its directory state`,
        );
        assert.equal(g.label, t.coming ? "Coming" : "Works with", `${t.name} sits under its state`);
      }
    }
    const metaTile = (page) =>
      page.sections
        .find((s) => s._type === "growHero")
        .works.find((g) => g.tiles.some((t) => t.name === "Meta"));
    assert.equal(metaTile(marketingPage()).label, "Coming", "Meta is Coming today");
    const metaLive = {
      addOns: ADD_ONS,
      directory: directoryWith(INTEGRATION_DIRECTORY, "Meta", "live"),
    };
    assert.equal(metaTile(marketingPage(metaLive)).label, "Works with", "a live Meta moves over");
    assert.throws(() => integration("Google Analytics"), /not in the integration catalogue/);
  });
});

describe("2 · the product bar's topics read the same table", () => {
  const bar = LOCAL_NAVIGATION.productBar.find((b) => b.href === MARKETING);

  it("Social, Ads and Website analytics carry the Coming chip; the other topics none", () => {
    for (const t of bar.topics) {
      const part = PAGE_PARTS[MARKETING][t.id];
      assert.equal(
        Boolean(t.coming),
        part ? partComing(part) : false,
        `topic ${t.id}: ${part ? "its catalogue state" : "no chip"}`,
      );
    }
    for (const id of Object.keys(PAGE_PARTS[MARKETING]))
      assert.ok(
        bar.topics.some((t) => t.id === id),
        `${id} is a topic of the bar`,
      );
  });

  it("a flipped launch state flips the topic", () => {
    const cat = {
      addOns: bookWith(ADD_ONS, "ads_connector", "live"),
      directory: INTEGRATION_DIRECTORY,
    };
    assert.equal(topicComing(MARKETING, { id: "ads" }), true);
    assert.equal(topicComing(MARKETING, { id: "ads" }, cat), false);
    assert.equal(
      topicComing(MARKETING, { id: "campaigns" }),
      undefined,
      "not a part: its own flag",
    );
  });

  it("every page part is an anchor of its page and a topic of its bar", () => {
    for (const [path, parts] of Object.entries(PAGE_PARTS)) {
      const page = LOCAL_DOCS.page.find((d) => d.path === path);
      assert.ok(page, `${path} is a page`);
      const anchors = new Set([...nodes(page)].map((n) => n.anchor).filter(Boolean));
      const topics = LOCAL_NAVIGATION.productBar.find((b) => b.href === path).topics;
      for (const id of Object.keys(parts)) {
        assert.ok(anchors.has(id), `${path}#${id} is on the page`);
        assert.ok(
          topics.some((t) => t.id === id),
          `${path}: ${id} is a bar topic`,
        );
      }
    }
  });
});

/** The price book add-on a price table row names (its name is the start of the add-on's). */
function addOnOfRow(rowName) {
  const ids = Object.keys(ADD_ONS).filter((id) =>
    ADD_ONS[id].name.toLowerCase().startsWith(rowName.toLowerCase()),
  );
  return ids.length === 1 ? ids[0] : undefined;
}
/** Rows of the Apps table that are no add-on of the price book (their state is their own). */
const NOT_ADD_ONS = new Set(["Video analysis", "Showcase studio"]);

describe("3 · the Apps price table reads the price book on every add-on row", () => {
  const rows = (table) => table.groups.flatMap((g) => g.rows);

  it("every row is an add-on of the price book, or a named exception", () => {
    for (const r of rows(priceTable())) {
      if (NOT_ADD_ONS.has(r.name) || r.cells.every((c) => c.text === "Free")) continue;
      assert.ok(addOnOfRow(r.name), `${r.name}: one add-on of the price book`);
    }
  });

  it("flipping any add-on's launch state in a copy flips its row, and no other", () => {
    const base = rows(priceTable());
    for (const r of base) {
      const id = addOnOfRow(r.name);
      if (!id) continue;
      const coming = ADD_ONS[id].launchState !== "live";
      assert.equal(r.status.kind, coming ? "coming" : "live", `${r.name}: the price book's state`);
      const flipped = rows(priceTable(bookWith(ADD_ONS, id, opposite(id))));
      const after = flipped.find((x) => x.name === r.name);
      assert.equal(after.status.kind, coming ? "live" : "coming", `${r.name}: flips with ${id}`);
      if (!coming) {
        assert.ok(
          after.cells.every((c) => c.text === NOT_ON_SALE),
          `${r.name}: no price once Coming`,
        );
        assert.equal(after.statusNote, undefined, `${r.name}: no status note once Coming`);
      }
      for (const other of flipped)
        if (other.name !== r.name)
          assert.deepEqual(
            other.status,
            base.find((x) => x.name === other.name).status,
            `flipping ${id} leaves ${other.name} alone`,
          );
    }
  });
});

describe("4 · every capability page: no hand-written state where a catalogue decides", () => {
  const PAGES = LOCAL_DOCS.page.filter((d) => d.path?.startsWith("/product/"));

  it("the capability pages are found", () => {
    assert.ok(PAGES.length >= 10, `${PAGES.length} capability pages`);
    assert.ok(PAGES.some((p) => p.path === MARKETING));
  });

  it("every provider tile is in the integrations directory and shows its state there", () => {
    for (const page of PAGES)
      for (const { tile, in: holder } of tiles(page)) {
        // Academorix's own managed sender is the product itself, not an integration.
        if (tile.name === "Academorix") continue;
        const entry = INTEGRATION_DIRECTORY.find((e) => e.name === tile.name);
        assert.ok(entry, `${page.path}: "${tile.name}" is in the integrations directory`);
        assert.equal(
          Boolean(tile.coming),
          entry.status === "coming",
          `${page.path}: "${tile.name}" shows its directory state`,
        );
        if (holder.label === "Works with")
          assert.ok(!tile.coming, `${page.path}: no Coming tile under "Works with"`);
      }
  });

  it("every add-on price row on a capability page shows the price book's state", () => {
    for (const page of PAGES)
      for (const n of nodes(page)) {
        if (!Array.isArray(n.cells) || !n.status || typeof n.name !== "string") continue;
        const id = addOnOfRow(n.name);
        if (!id) continue;
        assert.equal(
          n.status.kind,
          ADD_ONS[id].launchState === "live" ? "live" : "coming",
          `${page.path}: ${n.name}`,
        );
      }
  });

  it("no part named after a Coming provider or an add-on off sale carries a Live label", () => {
    const comingProviders = INTEGRATION_DIRECTORY.filter((e) => e.status === "coming").map(
      (e) => e.name,
    );
    const offSale = Object.values(ADD_ONS)
      .filter((d) => d.launchState !== "live")
      .map((d) => d.name);
    const names = [...comingProviders, ...offSale];
    const naming = (s) =>
      typeof s === "string" &&
      names.find((name) => new RegExp(`(^|[^\\p{L}])${name}([^\\p{L}]|$)`, "u").test(s));
    for (const page of PAGES)
      for (const n of nodes(page)) {
        // A price row of an add-on is checked against that add-on's own state (above): "Own WhatsApp
        // number" is an add-on on Academorix's account, live, while an academy's own WhatsApp
        // account is a Coming connection.
        if (Array.isArray(n.cells) && typeof n.name === "string" && addOnOfRow(n.name)) continue;
        // What the part is called: its name, title, text or the tile's provider.
        const about = [n.name, n.title, n.text].map(naming).find(Boolean);
        if (!about) continue;
        // Its label fields: the chip, the chip's words, a tag, a note beside the chip.
        for (const key of ["label", "statusLabel", "tag", "statusNote"])
          if (typeof n[key] === "string")
            assert.doesNotMatch(n[key], /\bLive\b/, `${page.path}: "${about}" labelled Live`);
        const status = typeof n.status === "object" && n.status ? n.status.kind : n.status;
        assert.ok(
          status !== "live" && status !== "shipped",
          `${page.path}: "${about}" with a Live chip`,
        );
      }
  });

  it("the page builders read the code catalogues by default", () => {
    assert.equal(CODE_CATALOGUES.addOns, ADD_ONS);
    assert.equal(CODE_CATALOGUES.directory, INTEGRATION_DIRECTORY);
    assert.deepEqual(
      marketingPage(),
      LOCAL_DOCS.page.find((d) => d.path === MARKETING),
      "the served Marketing page is the code catalogues' build",
    );
  });
});

/** Every row of a page's checklists, with the checklist group it sits in. */
function checklistRows(page) {
  return page.sections
    .filter((sec) => sec._type === "moduleChecklist")
    .flatMap((sec) => sec.groups.flatMap((g) => g.items.map((item) => ({ item, group: g.title }))));
}

/** Every add-on of a copy of the price book in one launch state. */
const bookAll = (launchState) =>
  Object.fromEntries(Object.entries(ADD_ONS).map(([id, d]) => [id, { ...d, launchState }]));
/** A copy of the integrations directory with every provider in one state. */
const directoryAll = (status) => INTEGRATION_DIRECTORY.map((e) => ({ ...e, status }));

describe("5 · every Marketing checklist chip comes from the catalogues (CTO ruling 2)", () => {
  const table = CHECKLIST_ROWS[MARKETING];

  it("Reviews inbox and reply drafts and Search visibility are Coming: no service code backs them", () => {
    const rows = checklistRows(marketingPage());
    for (const text of ["Reviews inbox and reply drafts", "Search visibility"]) {
      assert.ok(table[text]?.notBuilt, `${text}: not built, and the table says what is missing`);
      const row = rows.find((r) => r.item.text === text);
      assert.ok(row, `${text} is on the Marketing checklist`);
      assert.equal(row.item.status, "coming", `${text} carries the Coming chip`);
      const allLive = { addOns: bookAll("live"), directory: directoryAll("live") };
      const live = checklistRows(marketingPage(allLive)).find((r) => r.item.text === text);
      assert.equal(live.item.status, "coming", `${text}: Coming whatever the catalogues say`);
    }
  });

  it("a row of a page part reads that part, the same source as its figure and its bar topic", () => {
    const parts = PAGE_PARTS[MARKETING];
    assert.equal(table["Posting to your social channels from Academorix"], parts.social);
    assert.equal(table["The Ads app and hashed audiences"], parts.ads);
    assert.equal(table["Website and sign-up analytics"], parts["website-analytics"]);
  });

  it("every chip on the checklist is a catalogue-backed row; a row without one fails", () => {
    for (const cat of [
      CODE_CATALOGUES,
      { addOns: bookAll("live"), directory: directoryAll("live") },
      { addOns: bookAll("soon"), directory: directoryAll("coming") },
      { addOns: bookWith(ADD_ONS, "ads_connector", "live"), directory: INTEGRATION_DIRECTORY },
    ]) {
      const rows = checklistRows(marketingPage(cat));
      assert.ok(rows.length >= 20, "the Marketing checklist is found");
      for (const { item, group } of rows) {
        const source = table[item.text];
        if (item.status !== undefined)
          assert.ok(source, `"${item.text}" (${group}): its chip is not in CHECKLIST_ROWS`);
        assert.equal(
          item.status,
          source && partComing(source, cat) ? "coming" : undefined,
          `"${item.text}" (${group}): the chip its source asks for`,
        );
      }
      for (const text of Object.keys(table))
        assert.ok(
          rows.some((r) => r.item.text === text),
          `"${text}" of CHECKLIST_ROWS is on the Marketing checklist`,
        );
    }
  });

  it("a flipped catalogue flips only the rows it backs", () => {
    const chips = (cat) =>
      Object.fromEntries(
        checklistRows(marketingPage(cat)).map((r) => [r.item.text, r.item.status]),
      );
    const today = chips(CODE_CATALOGUES);
    const allLive = chips({ addOns: bookAll("live"), directory: directoryAll("live") });
    for (const [text, source] of Object.entries(table))
      assert.equal(allLive[text], source.notBuilt ? "coming" : undefined, `${text}: all live`);
    for (const text of Object.keys(today))
      if (!table[text]) assert.equal(allLive[text], undefined, `${text}: no source, no chip`);
  });

  it("every capability page's checklist rows in the table are on that page", () => {
    for (const [path, rows] of Object.entries(CHECKLIST_ROWS)) {
      const page = LOCAL_DOCS.page.find((d) => d.path === path);
      assert.ok(page, `${path} is a page`);
      const onPage = checklistRows(page).map((r) => r.item.text);
      for (const text of Object.keys(rows)) assert.ok(onPage.includes(text), `${path}: "${text}"`);
    }
  });

  it("the Works-with partners are the directory's ad providers, and follow it", () => {
    const works = (page) => page.sections.find((sec) => sec._type === "growWorks");
    assert.deepEqual(
      works(marketingPage()).tiles.map((t) => t.name),
      adsProviders(),
    );
    assert.ok(adsProviders().length >= 2, "at least two ads providers");
    const extra = [
      ...INTEGRATION_DIRECTORY,
      {
        name: "Snap",
        status: "coming",
        category: "ads",
        price: { kind: "addOn", addOn: "ads_connector" },
      },
    ];
    const page = marketingPage({ addOns: ADD_ONS, directory: extra });
    assert.ok(
      works(page).tiles.some((t) => t.name === "Snap" && t.coming),
      "a new ads provider in the directory joins the tiles, in its state",
    );
  });
});
