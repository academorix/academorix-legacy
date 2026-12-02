/**
 * The integrations hub (ACA-2609; boards AppsStoreHub, AppsStoreHubDark, AppsStoreHubPhone P1-P2 and
 * Dark; apps/academorix/docs/src/internal/standards/ui.md "The integrations hub" and "Partner tiles"): `/integrations` is the hero
 * beside the drift-and-connect drawing of every connection of the catalogue, the directory "Every
 * connection, by what it does" with the app each lives in, and the store's request slab. Every status
 * comes from the one status source for the environment the page is served in (the store catalogue:
 * the connection and the app it lives in, the Ops record first, then the pilot switches, off in
 * production), never a hand-written list; marks only from provider-marks.ts
 * (UAE PASS keeps a named slot until the official kit file is in the repository); the motion is
 * transform only, held while paused or out of view and absent under reduced motion; every store link
 * follows the store's production switch; Marketing's "Works with" band takes the hub's tiles and status.
 * r3 (CTO ruling, 30 Nov): every tile and card links the connection's own page, and the "not in the
 * list" boxes (Zapier, the developer API, writing to us) are drawn only where each is true.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => readFileSync(join(WEB, rel), "utf8");

const {
  DOT_AT,
  DOT_RUN,
  DRIFT_PX,
  HUB_APPS,
  HUB_APP_KEYS,
  HUB_APP_OF,
  HUB_DRAW_ORDER,
  HUB_FIELD,
  HUB_SLOTS,
  OFFICIAL_MARK_SLOTS,
  hubCardIds,
  hubConnections,
  hubCounts,
  hubDetailHref,
  hubDrift,
  hubGateStatus,
  hubLines,
  hubPlace,
  hubReachItems,
  hubStatus,
  hubStoreLinks,
  hubTile,
  inDrawOrder,
  partnerComing,
} = await import("../../src/functions/apps-store/hub.function.ts");
const { buildStoreCatalogue, storePageApps } =
  await import("../../src/functions/apps-store/catalogue.function.ts");
const { slugOfAddOn } =
  await import("../../src/constants/marketing/content/apps-store.constant.ts");
const { addOnChipKey } =
  await import("../../src/constants/marketing/content/docs/land/addons-prices.constant.ts");
const { PROVIDER_MARKS } = await import("../../src/components/land/kit/provider-marks.ts");
const { INTEGRATION_DIRECTORY } =
  await import("../../src/components/land/sections/integrations/catalogue.ts");
const INTEGRATIONS_DOCS =
  await import("../../src/constants/marketing/content/docs/land/integrations.constant.ts");
const GROW_DOCS =
  await import("../../src/constants/marketing/content/docs/land/tours-grow.constant.ts");
const { AR } = await import("../../src/constants/marketing/content/ar/index.ts");
const { RU } = await import("../../src/constants/marketing/content/ru/index.ts");

const entries = storePageApps(null);
const slugs = INTEGRATION_DIRECTORY.map((e) => e.slug);

/** The hub's source where a page is served: the catalogue built with `record` and `flags`. */
const sourceIn = (env, record = null, flags = null) => ({
  entries: buildStoreCatalogue({
    shots: {},
    captured: {},
    statusRecord: record,
    flagOverrides: flags,
  }).entries,
  env,
  record,
});
const dev = sourceIn("development");
const prod = sourceIn("production");
/** A store entry's status in the source's environment. */
const statusOf = (src, id) => src.entries.find((e) => e.id === id)?.availability[src.env].status;

/** The Ops record's chip of a store add-on (its landing page), as the website endpoint keys it. */
const addOnChip = (id) => {
  const slug = slugOfAddOn(id);
  assert.ok(slug, `${id} has a landing page whose chip the Ops record carries`);
  return addOnChipKey(slug);
};
const record = (pairs) => new Map(pairs);

const pageDoc = (docs, path) =>
  Object.values(docs)
    .flatMap((v) => (Array.isArray(v) ? v : [v]))
    .find((d) => d && typeof d === "object" && d.path === path);

describe("integrations hub: every connection of the catalogue, once", () => {
  it("names an app and a place on the board for every connection of the directory", () => {
    assert.deepEqual(Object.keys(HUB_APP_OF).sort(), [...slugs].sort());
    assert.deepEqual(Object.keys(HUB_SLOTS).sort(), [...slugs].sort());
    for (const key of Object.values(HUB_APP_OF)) assert.ok(HUB_APP_KEYS.includes(key), key);
    assert.deepEqual(Object.keys(HUB_APPS).sort(), [...HUB_APP_KEYS].sort());
  });

  it("draws all 19 connections, in the directory's order, and counts them", () => {
    const all = hubConnections(dev);
    assert.equal(all.length, 19);
    assert.deepEqual(
      all.map((c) => c.slug),
      slugs,
    );
    const counts = hubCounts(all);
    assert.equal(counts.all, 19);
    assert.equal(counts.live + counts.coming, 19);
    assert.equal(counts.live, all.filter((c) => c.status === "live").length);
  });

  it("draws the tiles clockwise from the top as the board places them", () => {
    assert.deepEqual(HUB_DRAW_ORDER, [
      "stripe",
      "zapier",
      "webhooks-api",
      "google-calendar",
      "meta",
      "tiktok",
      "footbar",
      "odoo",
      "xero",
      "quickbooks",
      "xbotgo",
      "resend",
      "uae-pass",
      "tawk-to",
      "freshdesk",
      "zendesk",
      "whatsapp",
      "twilio",
      "unifonic",
    ]);
    const drawn = inDrawOrder(hubConnections(dev));
    assert.deepEqual(
      drawn.map((c) => c.slug),
      HUB_DRAW_ORDER,
    );
    // one the order does not name goes last, in its own order
    assert.deepEqual(
      inDrawOrder([{ slug: "new-b" }, { slug: "zapier" }, { slug: "new-a" }]).map((c) => c.slug),
      ["zapier", "new-b", "new-a"],
    );
  });
});

describe("integrations hub: status from the one source", () => {
  it("is Live only when the connection and its app both read Live where the page is served", () => {
    for (const src of [dev, sourceIn("staging"), prod])
      for (const slug of slugs) {
        const own = statusOf(src, slug);
        const app = hubGateStatus(HUB_APPS[HUB_APP_OF[slug]].gate, src);
        const want = own === "live" && (app === null || app === "live") ? "live" : "coming";
        assert.equal(hubStatus(slug, src), want, `${slug} ${src.env}`);
      }
    assert.equal(hubStatus("not-a-connection", dev), null);
  });

  it("in production, Payments, the Ads connector and Wearables show Coming while their switches are off", () => {
    for (const slug of ["stripe", "meta", "tiktok", "footbar"])
      assert.equal(hubStatus(slug, prod), "coming", slug);
    // where the switches are on (development and staging), the Live ones read Live
    for (const slug of ["stripe", "meta"])
      assert.equal(hubStatus(slug, dev), statusOf(dev, slug) === "live" ? "live" : "coming", slug);
  });

  it("goes Live with the switch, and with nothing else", () => {
    const on = sourceIn("production", null, {
      "apps.payments.live": true,
      "apps.adsConnector.live": true,
    });
    assert.equal(hubStatus("stripe", on), statusOf(on, "stripe") === "live" ? "live" : "coming");
    for (const slug of ["meta", "tiktok"])
      assert.equal(
        hubStatus(slug, on),
        statusOf(on, slug) === "live" && statusOf(on, "ads-connector") === "live"
          ? "live"
          : "coming",
        slug,
      );
    // The Ads connector stays Coming while the price book has it off sale (CTO 28 Nov).
    assert.equal(statusOf(on, "ads-connector"), "coming");
    // an Ops chip cannot lift an app over its switch
    const chip = sourceIn("production", record([[addOnChip("ads_connector"), "live"]]));
    for (const slug of ["meta", "tiktok"]) assert.equal(hubStatus(slug, chip), "coming", slug);
  });

  it("follows the Ops record's chips: Payments' page, the developer API", () => {
    const off = sourceIn("development", record([["/product/payments", "coming"]]));
    assert.equal(hubStatus("stripe", off), "coming");
    // Beta by invitation is not "Live today"
    const beta = sourceIn("development", record([["/product/payments", "beta_invite"]]));
    assert.equal(hubStatus("stripe", beta), "coming");
    const api = sourceIn("development", record([[addOnChip("developer_api"), "coming"]]));
    assert.equal(statusOf(api, "developer-api"), "coming");
    assert.equal(hubStatus("webhooks-api", api), "coming");
  });

  it("reads an add-on app through the store's own entry (Footbar lives in Wearables)", () => {
    for (const src of [dev, prod]) {
      const app = statusOf(src, "wearables") ?? "coming";
      const own = statusOf(src, "footbar");
      assert.equal(hubStatus("footbar", src), own === "live" && app === "live" ? "live" : "coming");
    }
    // an add-on the store does not list reads Coming
    const bare = {
      entries: dev.entries.filter((e) => e.id !== "ads-connector"),
      env: "development",
      record: null,
    };
    assert.equal(hubGateStatus(HUB_APPS["ads-connector"].gate, bare), "coming");
    assert.deepEqual(HUB_APPS.wearables.gate, { kind: "store", id: "wearables" });
    assert.deepEqual(HUB_APPS["ads-connector"].gate, { kind: "store", id: "ads-connector" });
    assert.deepEqual(HUB_APPS.payments.gate, { kind: "chip", key: "/product/payments" });
  });

  it("keeps accounting and the support desks Coming whatever the record or the switches say", () => {
    const loud = sourceIn("production", record([["/product/payments", "live"]]), {
      "apps.payments.live": true,
      wearables: true,
    });
    for (const src of [loud, dev])
      for (const slug of ["quickbooks", "xero", "odoo", "zendesk", "freshdesk", "tawk-to"])
        assert.equal(hubStatus(slug, src), "coming", `${slug} ${src.env}`);
  });

  it("writes no status of its own", () => {
    const src = read("src/functions/apps-store/hub.function.ts");
    assert.doesNotMatch(src, /status:\s*"(live|coming)"/);
    const view = read("src/components/land/sections/integrations/hub.tsx");
    assert.doesNotMatch(view, /status[=:]\s*"(live|coming)"/);
    // the page reads the environment it is served in, as the store does
    assert.match(view, /storeEnv\(\{/);
  });
});

describe("integrations hub: tiles and marks", () => {
  it("takes the approved mark, our own app's tile, or the typed name", () => {
    assert.equal(hubTile("stripe", entries).kind, "mark");
    assert.deepEqual(hubTile("webhooks-api", entries), { kind: "app", name: "developer-api" });
    assert.equal(hubTile("zendesk", entries).kind, "name");
    const unifonic = hubTile("unifonic", entries);
    assert.equal(unifonic.kind, "mark");
    assert.ok(unifonic.mark.src, "Unifonic is the official file");
    const byslug = Object.fromEntries(hubConnections(dev).map((c) => [c.slug, c]));
    assert.equal(byslug.unifonic.wide, true);
    assert.equal(byslug.zendesk.wide, true);
    assert.equal(byslug.stripe.wide, false);
  });

  it("keeps UAE PASS a named slot until the official kit file is in the repository", () => {
    assert.ok(OFFICIAL_MARK_SLOTS["uae-pass"], "the slot is named");
    assert.match(OFFICIAL_MARK_SLOTS["uae-pass"].source, /official UAE PASS kit/);
    for (const slug of Object.keys(OFFICIAL_MARK_SLOTS))
      assert.equal(
        Object.hasOwn(PROVIDER_MARKS, slug),
        false,
        `${slug}: its file is in provider-marks.ts, so remove its slot`,
      );
    assert.deepEqual(hubTile("uae-pass", entries), { kind: "name" });
    // the board's stand-in drawing never ships: the only UAE PASS file the public assets may hold is
    // the official kit file that provider-marks.ts names (none yet)
    const files = readdirSync(join(WEB, "public"), { recursive: true }).map(String);
    const official = Object.hasOwn(PROVIDER_MARKS, "uae-pass")
      ? PROVIDER_MARKS["uae-pass"].src
      : null;
    assert.deepEqual(
      files.filter((f) => /uae[-_ ]?pass/i.test(f)),
      official ? [official.replace(/^\//, "")] : [],
      "a UAE PASS file in public/ that provider-marks.ts does not name as the official kit file",
    );
  });

  it("never draws a mark the kit does not hold", () => {
    for (const c of hubConnections(dev))
      if (c.tile.kind === "mark") assert.equal(c.tile.mark, PROVIDER_MARKS[c.slug], c.slug);
  });
});

describe("integrations hub: the drawing", () => {
  it("joins every tile to the middle; a Live line carries its dot, a Coming one none", () => {
    const all = inDrawOrder(hubConnections(dev));
    const lines = hubLines(all);
    assert.equal(lines.length, all.length);
    for (const l of lines) {
      assert.match(l.d, /^M350 370 L/);
      assert.equal(l.dot === null, l.status === "coming", l.slug);
    }
  });

  it("puts the dot and its run where the board does (Stripe: 350, 204.6, run 0, -75.2)", () => {
    const stripe = hubConnections(dev).find((c) => c.slug === "stripe");
    const [line] = hubLines([{ ...stripe, status: "live" }]);
    assert.deepEqual(line.dot, { cx: 350, cy: 204.6, dx: 0, dy: -75.2 });
    assert.equal(DOT_AT, 0.55);
    assert.equal(DOT_RUN, 0.25);
  });

  it("places a tile in % of the 700 x 740 field, from the inline start", () => {
    assert.deepEqual(HUB_FIELD, { width: 700, height: 740 });
    assert.deepEqual(hubPlace({ x: 350, y: 370, tilt: -4 }), {
      x: "50.000%",
      y: "50.000%",
      tilt: "-4deg",
    });
  });

  it("drifts each tile a few pixels on its own pace", () => {
    const drifts = HUB_DRAW_ORDER.map((_, i) => hubDrift(i));
    for (const d of drifts) {
      assert.ok(Math.hypot(d.dx, d.dy) <= DRIFT_PX + 0.1);
      assert.ok(d.seconds >= 7 && d.seconds <= 11);
    }
    for (let i = 1; i < drifts.length; i++)
      assert.notDeepEqual(drifts[i], drifts[i - 1], `tiles ${i - 1} and ${i} move together`);
  });

  it("moves by transform only, held unless running, and never under reduced motion", () => {
    const css = read("src/styles/land/integrations.css");
    const hub = css.slice(css.indexOf("The integrations hub (ACA-2609"));
    for (const [, body] of hub.matchAll(/@keyframes ih-[a-z]+ \{([\s\S]*?)\n\}/g))
      assert.doesNotMatch(body, /\b(top|left|right|bottom|width|height|margin|opacity)\s*:/);
    const motion = hub.slice(hub.indexOf("@media (prefers-reduced-motion: no-preference)"));
    assert.match(motion, /animation-play-state: paused/);
    assert.match(motion, /\.ih-map\[data-run\] \.ih-drift/);
    assert.equal(
      [...hub.matchAll(/animation:/g)].length,
      [...motion.slice(0, motion.indexOf("/* ── the directory")).matchAll(/animation:/g)].length,
      "every animation sits under prefers-reduced-motion: no-preference",
    );
  });

  it("pauses with a plain button that says what pressing does, and drops it under reduced motion", () => {
    const stage = read("src/components/land/sections/integrations/hub-stage.tsx");
    assert.match(stage, /useDemoInView\(ref\)/);
    assert.match(stage, /data-demo-free=""/);
    assert.doesNotMatch(stage, /aria-pressed/);
    assert.match(stage, /demo\.reduced \? null/);
    assert.match(stage, /paused \? labels\.play : labels\.pause/);
    assert.match(stage, /aria-hidden="true" className="ih-map"/);
  });
});

describe("integrations hub: the store's links", () => {
  const staging = { appEnv: "staging", storeUrl: "https://apps.staging.academorix.com" };
  const production = { appEnv: "production", storeUrl: "https://apps.academorix.com" };

  it("links the store's home and its request where the store serves", () => {
    const en = hubStoreLinks("en", "en", staging);
    assert.ok(en.home);
    assert.equal(en.request, `${en.home}#request`);
    const ar = hubStoreLinks("ar", "en", staging);
    assert.match(ar.home, /\/ar/);
  });

  it("links nothing of the store where it does not serve (production, switch off)", () => {
    assert.deepEqual(hubStoreLinks("en", "en", production), { home: null, request: null });
  });
});

describe("integrations hub: the page's words", () => {
  const doc = pageDoc(INTEGRATIONS_DOCS, "/integrations");

  it("is the hero, the directory, the not-in-the-list boxes and the request slab, the hub first", () => {
    assert.ok(doc, "the /integrations document");
    assert.deepEqual(
      doc.sections.map((s) => s._type),
      [
        "integrationsHub",
        "integrationsWords",
        "integrationsApps",
        "integrationsReach",
        "integrationsRequest",
      ],
    );
  });

  it("fills its counts and the app's name from the catalogue", () => {
    const hub = doc.sections.find((s) => s._type === "integrationsHub");
    for (const key of ["summary", "liveKey", "comingKey"]) assert.match(hub[key], /\{count\}/);
    assert.equal(hub.storeClosed.href, "/product/apps");
    const apps = doc.sections.find((s) => s._type === "integrationsApps");
    assert.match(apps.inApp, /\{app\}/);
    assert.deepEqual(apps.apps.map((a) => a.key).sort(), [...HUB_APP_KEYS].sort());
    for (const a of apps.apps) assert.ok(a.name.trim(), a.key);
  });

  it("has every word in Arabic and Russian", () => {
    const hub = doc.sections.find((s) => s._type === "integrationsHub");
    const apps = doc.sections.find((s) => s._type === "integrationsApps");
    const reach = doc.sections.find((s) => s._type === "integrationsReach");
    const words = [
      hub.eyebrow,
      hub.summary,
      hub.title,
      hub.body,
      hub.demo.label,
      hub.store,
      hub.storeClosed.label,
      hub.liveKey,
      hub.comingKey,
      hub.worksWith,
      hub.pause,
      hub.play,
      apps.title,
      apps.lede,
      apps.inApp,
      ...apps.apps.map((a) => a.name),
      reach.eyebrow,
      reach.title,
      ...reach.items.flatMap((i) => [i.title, i.body, ...(i.link ? [i.link.label] : [])]),
    ];
    for (const w of words) {
      assert.ok(AR.strings[w], `ar: ${w}`);
      assert.ok(RU.strings[w], `ru: ${w}`);
    }
    for (const w of ["{count}", "{app}"])
      for (const [lang, dict] of [
        ["ar", AR],
        ["ru", RU],
      ])
        for (const k of words.filter((x) => x.includes(w)))
          assert.ok(dict.strings[k].includes(w), `${lang} keeps ${w} in "${k}"`);
  });

  it("registers the four sections and mirrors them in the Studio schema", () => {
    const registry = read("src/components/land/sections/integrations/index.tsx");
    assert.match(registry, /integrationsReach: IntegrationsReachBlock,/);
    for (const t of [
      "integrationsHub",
      "integrationsApps",
      "integrationsReach",
      "integrationsRequest",
    ]) {
      assert.match(registry, new RegExp(`${t}: `));
      assert.match(
        read("../cms/src/constants/schema-types/sections/land/integrations.constant.ts"),
        new RegExp(`"${t}"`),
      );
      assert.match(
        read("src/constants/marketing/content/schema/land/integrations.constant.ts"),
        new RegExp(`"${t}"`),
      );
    }
  });
});

describe("integrations hub r3: every tile links its provider's page", () => {
  const view = read("src/components/land/sections/integrations/hub.tsx");
  const route = read("src/app/[locale]/integrations/[slug]/page.tsx");

  it("links /integrations/<slug>, a page the route builds for every connection", () => {
    assert.match(route, /INTEGRATION_DIRECTORY\.map\(\(e\) => \(\{ slug: e\.slug \}\)\)/);
    for (const c of hubConnections(dev)) {
      assert.equal(hubDetailHref(c.slug), `/integrations/${c.slug}`);
      assert.ok(slugs.includes(c.slug), `${c.slug} has its own page`);
    }
  });

  it("makes every directory card the link, named by the provider and its status", () => {
    assert.match(
      view,
      /<Link\s+aria-describedby=\{`[^`]*`\}\s+aria-label=\{fill\(words\?\.cardLabel[\s\S]*?className="ih-cell"\s+href=\{localePath\(hubDetailHref\(c\.slug\), locale\)\}/,
    );
    assert.doesNotMatch(view, /<li key=\{c\.slug\} className="ih-cell">/, "the card is the link");
  });

  it("links each tile of the drawing for a pointer, out of the tab order", () => {
    assert.match(
      view,
      /<Link\s+className="ih-tile-a"\s+href=\{localePath\(hubDetailHref\(c\.slug\), locale\)\}\s+tabIndex=\{-1\}\s*>/,
    );
    // the drawing stays decorative: the directory's cards are the keyboard's links
    assert.match(
      read("src/components/land/sections/integrations/hub-stage.tsx"),
      /aria-hidden="true"/,
    );
  });
});

describe("integrations hub r4: every provider tile links its page and says all it shows", () => {
  const view = read("src/components/land/sections/integrations/hub.tsx");
  const css = read("src/styles/land/integrations.css");
  const routeSlugs = new Set(slugs);

  it("leaves no provider page without a link from the hub: one card and one tile per page", () => {
    for (const src of [dev, prod]) {
      const linked = hubConnections(src).map((c) => hubDetailHref(c.slug));
      assert.deepEqual(
        [...linked].sort(),
        [...routeSlugs].map((s) => `/integrations/${s}`).sort(),
        `${src.env}: every /integrations/<slug> the route builds has its card, and nothing else`,
      );
    }
    // the directory's cards and the drawing's tiles both draw from that one list
    assert.equal([...view.matchAll(/hubDetailHref\(c\.slug\)/g)].length, 2);
  });

  it("gives every card ids of its own, the same for the same card", () => {
    const ids = slugs.map((s) => hubCardIds("integrations-apps", s));
    const all = ids.flatMap((i) => [i.category, i.app]);
    assert.equal(new Set(all).size, slugs.length * 2, "no id repeats on the page");
    assert.deepEqual(hubCardIds("integrations-apps", "stripe"), {
      category: "integrations-apps-stripe-category",
      app: "integrations-apps-stripe-app",
    });
    assert.notDeepEqual(hubCardIds("a", "stripe"), hubCardIds("b", "stripe"));
  });

  it("describes each card's link by its category and its In the app line", () => {
    assert.match(view, /const ids = hubCardIds\(anchor, c\.slug\);/);
    assert.match(view, /aria-describedby=\{`\$\{ids\.category\} \$\{ids\.app\}`\}/);
    assert.match(
      view,
      /<small id=\{ids\.category\}>\{categoryName\(words, c\.category\)\}<\/small>/,
    );
    assert.match(
      view,
      /<p id=\{ids\.app\}>\{fill\(section\.inApp, \{ app: appName\(c\.app\.key\) \}\)\}<\/p>/,
    );
  });

  it("eases the card's press with its background, and drops the press under reduced motion", () => {
    const cell = css.slice(css.indexOf("  .ih-cell {"), css.indexOf("  .ih-cell:focus-visible"));
    assert.match(cell, /transition:[\s\S]*transform 140ms ease-out;/);
    assert.match(
      css,
      /prefers-reduced-motion: reduce\) \{\s*\.ih-cell:active \{\s*transform: none;/,
    );
  });
});

describe("integrations hub r3: the not-in-the-list boxes, only where true", () => {
  const doc = pageDoc(INTEGRATIONS_DOCS, "/integrations");
  const reach = doc.sections.find((s) => s._type === "integrationsReach");
  const titles = (items) => items.map((i) => i.title);
  const request = "https://apps.staging.academorix.com/#request";

  it("carries Zapier, the developer API and writing to us, tied to their connections", () => {
    assert.deepEqual(
      reach.items.map((i) => i.statusOf ?? null),
      ["zapier", "webhooks-api", null],
    );
    for (const i of reach.items) if (i.statusOf) assert.ok(slugs.includes(i.statusOf), i.statusOf);
  });

  it("claims only what the product does today", () => {
    const words = JSON.stringify(reach);
    assert.doesNotMatch(words, /private apps/i, "no private apps exist in the product");
    assert.doesNotMatch(words, /because academies asked/i);
    assert.doesNotMatch(words, /on the way/i, "no hand-written list of what is coming");
    const events = read(
      "../../../services/platform/webhooks/src/modules/webhooks/functions/domain.function.ts",
    );
    for (const t of ["invoice.issued", "athlete.registered", "attendance.submitted"])
      assert.ok(events.includes(`"${t}"`), `${t} is a webhook event`);
  });

  it("shows a connection's box only while that connection reads Live where the page is served", () => {
    assert.deepEqual(titles(hubReachItems(reach.items, dev, request)), [
      "Zapier and webhooks",
      "The developer API",
    ]);
    const apiOff = sourceIn("development", record([[addOnChip("developer_api"), "coming"]]));
    assert.equal(hubStatus("webhooks-api", apiOff), "coming");
    assert.deepEqual(titles(hubReachItems(reach.items, apiOff, request)), ["Zapier and webhooks"]);
  });

  it("offers writing to us only where the store's request slab is not served", () => {
    const closed = hubStoreLinks("en", "en", {
      appEnv: "production",
      storeUrl: "https://apps.academorix.com",
    });
    assert.equal(closed.request, null);
    assert.deepEqual(titles(hubReachItems(reach.items, prod, closed.request)), [
      "Zapier and webhooks",
      "The developer API",
      "Tell us which tool",
    ]);
    assert.ok(
      titles(hubReachItems(reach.items, prod, request)).every((t) => t !== "Tell us which tool"),
    );
  });

  it("leaves a box out when the hub does not list its connection, and the section when none is true", () => {
    assert.deepEqual(hubReachItems([{ title: "x", statusOf: "nobody" }], dev, null), []);
    assert.deepEqual(hubReachItems([{ title: "ask" }], dev, request), []);
    assert.match(
      read("src/components/land/sections/integrations/hub.tsx"),
      /if \(items\.length === 0\) return null;/,
    );
  });
});

describe("partner tiles: Marketing's Works with band", () => {
  const marketing = pageDoc(GROW_DOCS, "/product/marketing");
  const band = marketing?.sections.find((s) => s._type === "growWorks");

  it("says works with, not endorsed by", () => {
    assert.ok(band, "Marketing's growWorks band");
    assert.match(band.lede, /Works with, not endorsed by/);
  });

  it("takes the hub's status for a connection of the catalogue, never the band's own flag", () => {
    assert.equal(partnerComing("Meta", false, prod), true);
    assert.equal(partnerComing("TikTok", undefined, prod), true);
    assert.equal(partnerComing("Stripe", true, dev), hubStatus("stripe", dev) !== "live");
    assert.equal(partnerComing("stripe", false, prod), true);
    // a partner the directory does not list keeps the band's flag
    assert.equal(partnerComing("Instagram", undefined, prod), false);
    assert.equal(partnerComing("Instagram", true, prod), true);
  });

  it("draws each partner on the hub's solid tile, with the Coming chip from that status", () => {
    const view = read("src/components/land/sections/tours-grow/split.tsx");
    assert.match(view, /<PartnerTile /);
    assert.match(view, /partnerComing\(t\.name, t\.coming, source\)/);
    assert.match(view, /hubSourceNow\(\)/);
    assert.match(view, /className="ih-partners"/);
  });
});
