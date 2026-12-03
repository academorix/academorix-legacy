/**
 * Guardrail (ACA-3144, CTO ruling 2 Dec, display only): an add-on the price book does not sell yet
 * is never listed as a plain feature. Where the landing lists what Academorix does, every mention
 * of video analysis, Showcase studio, Shop or Workforce carries the Coming chip, and the plans' video
 * footage hours stay listed (the numbers are the price book's, unchanged) with the Coming chip. The
 * set of add-ons is read from the price book (`ADD_ONS[id].launchState`), never typed here, so the
 * day one is put on sale every chip goes with it.
 *
 * What it reads, on every landing document (`LOCAL_DOCS`):
 *   - checklists and lists of capabilities: an object in an `items`, `points`, `checks`, `cards`
 *     or `tiles` array whose `text` or `title` names a Coming add-on must carry `status: "coming"`
 *     or a Coming chip (`chip.kind === "coming"`). The add-on's own pages (`/pricing/add-ons/<slug>`,
 *     `/product/shop`) are Coming as a whole and checked by addon-coming-pages;
 *   - the plan tables: the AI page's allowance table keeps its "Video hours a month" row with the
 *     price book's hours and the Coming chip; the pricing comparison's footage-hours row carries the
 *     Coming chip; no plan card names footage hours without it;
 *   - the AI page's Vision chapter (video analysis) carries the Coming chip, and its footage-hours
 *     line says Coming.
 * `listFaults` and `allowanceFaults` are proven to fail on fixtures that list a Coming add-on with
 * no chip.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../../src/constants/marketing/content";
const D = "../../../../../packages/academorix/domain/src/core/billing";
const { ADD_ONS } = await import(`${D}/pricing-catalogue.ts`);
const { ACADEMY_PLAN_IDS, VIDEO_ANALYSES_PER_MONTH, VIDEO_MINUTES_PER_UNIT } = await import(
  `${D}/academy-plans.ts`
);
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { PRICING_PAGES } = await import(`${C}/docs/land/pricing.constant.ts`);

const ALL_DOCS = Object.values(LOCAL_DOCS).flat();

/**
 * How each add-on is named in a list (its price-book name is longer: "Workforce (tasks, checklists,
 * duty rota)"). "Staff and workforce" is the staff page, which is on sale; only Workforce is Coming.
 */
const NAMED = {
  video_analysis: /\bvideo analy[sz]|\bhighlight reels?\b|\bfootage hours?\b/i,
  showcase: /\bshowcase studio\b/i,
  shop: /\bshop\b/i,
  operations: /(?<!staff and )\bworkforce\b/i,
};
/** The add-on's own pages: Coming as a whole (addon-coming-pages checks them). */
const OWN_PAGES = {
  video_analysis: ["/pricing/add-ons/video-analysis"],
  showcase: ["/pricing/add-ons/showcase-studio"],
  shop: ["/pricing/add-ons/shop", "/product/shop"],
  operations: ["/pricing/add-ons/workforce"],
};
/** The arrays that hold a list a visitor reads as "what it does". */
const LISTS = new Set(["items", "points", "checks", "cards", "tiles"]);

/** The add-ons of NAMED the price book has off sale (soon or after launch), read from the book. */
const COMING = Object.keys(NAMED).filter((id) => ADD_ONS[id].launchState !== "live");

const isComing = (o) => o.status === "coming" || o.chip?.kind === "coming";
const pathOf = (doc) => doc.path ?? doc.slug ?? doc._id;

/** Every list entry (in `docs`) that names an add-on of `ids` with no Coming mark. */
export function listFaults(docs, ids = COMING) {
  const out = [];
  const walk = (v, at, doc, inList) => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${at}[${i}]`, doc, inList));
    if (!v || typeof v !== "object") return;
    if (inList) {
      const words = [v.text, v.title].filter((x) => typeof x === "string").join(" ");
      for (const id of ids)
        if (words && NAMED[id].test(words) && !OWN_PAGES[id].includes(pathOf(doc)) && !isComing(v))
          out.push(`${pathOf(doc)}${at}: "${words.slice(0, 70)}" names ${id} with no Coming chip`);
    }
    for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`, doc, LISTS.has(k));
  };
  for (const doc of docs) walk(doc, "", doc, false);
  return out;
}

/** What is wrong with a plan table's footage-hours row while video analysis is Coming. */
export function allowanceFaults(section, hours) {
  const row = section.rows.find((r) => /\bvideo hours\b|\bfootage\b/i.test(r.label));
  if (!row) return [`${section._key}: no video hours row (the ruling keeps it)`];
  const out = [];
  if (row.status !== "coming") out.push(`${row.label}: status "${row.status}"`);
  if (JSON.stringify(row.values) !== JSON.stringify(hours))
    out.push(`${row.label}: ${JSON.stringify(row.values)} is not the price book's ${hours}`);
  return out;
}

const aiDoc = ALL_DOCS.find((d) => pathOf(d) === "/ai" || d.slug === "ai");
const aiSection = (type) => aiDoc.sections.find((s) => s._type === type);
const HOURS = ACADEMY_PLAN_IDS.map((p) =>
  ((VIDEO_ANALYSES_PER_MONTH[p] * VIDEO_MINUTES_PER_UNIT) / 60).toLocaleString("en-US"),
);

test("of the ruling's four, video analysis stays Coming; Shop, Showcase and Workforce are on sale (ACA-3144, ACA-3030)", () => {
  assert.ok(COMING.includes("video_analysis"), "video_analysis is Coming");
  for (const id of ["showcase", "shop", "operations"])
    assert.ok(!COMING.includes(id), `${id} is on sale`);
});

test("every checklist and capability list marks a Coming add-on Coming (coaching, marketing, staff, sports, /product)", () => {
  assert.deepEqual(listFaults(ALL_DOCS), []);
  // The lists the ruling names are among those read, and they carry the chip.
  const item = (path, text) => {
    const doc = ALL_DOCS.find((d) => pathOf(d) === path);
    assert.ok(doc, path);
    let found;
    const walk = (v) => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (v && typeof v === "object") {
        if (v.text === text || v.title === text) found ??= v;
        Object.values(v).forEach(walk);
      }
    };
    walk(doc);
    assert.ok(found, `${path}: "${text}"`);
    return found;
  };
  assert.ok(isComing(item("/product/coaching", "Video analysis and highlight reels")));
  assert.ok(isComing(item("/product", "Video analysis")));
  // On sale since ACA-3030: their entries drop the Coming chip with the price book.
  assert.ok(!isComing(item("/product/marketing", "Showcase studio for match clips")));
  assert.ok(!isComing(item("/product/staff", "Workforce tasks with evidence and sign-off")));
  assert.ok(!isComing(item("/product", "Shop")));
});

test("the plan tables keep the footage hours, with the Coming chip (AI page, pricing comparison, plan cards)", () => {
  const coming = COMING.includes("video_analysis");
  const allowance = aiSection("aiAllowance");
  if (coming) assert.deepEqual(allowanceFaults(allowance, HOURS), []);
  // The pricing comparison's footage-hours row carries the Coming chip.
  const compare = PRICING_PAGES.flatMap((p) => p.sections).find(
    (s) => s._type === "pricingComparison",
  );
  const footage = compare.groups.flatMap((g) => g.rows).find((r) => /footage/i.test(r.feature));
  assert.ok(footage, "the comparison keeps its footage-hours row");
  if (coming)
    assert.ok(
      compare.priceGroup.statuses.some(
        (x) => x.feature === footage.feature && x.status === "coming",
      ),
      footage.feature,
    );
  // No plan card names footage or video hours without saying Coming.
  for (const page of PRICING_PAGES)
    for (const s of page.sections.filter((x) => x._type === "pricingPlans"))
      for (const plan of s.plans)
        for (const line of [...(plan.features ?? []), plan.limits ?? ""])
          if (coming && /video|footage/i.test(line))
            assert.match(line, /\bComing\b/, `${plan.id}: ${line}`);
});

test("the AI page's Vision chapter is Coming, and its footage-hours line says so", () => {
  if (!COMING.includes("video_analysis")) return;
  const journey = aiSection("aiJourney");
  const vision = journey.chapters.find((c) => c.anchor === "vision");
  assert.equal(vision.status, "coming", "the Vision chapter's chip");
  const lines = journey.chapters
    .filter((c) => c.status !== "coming")
    .flatMap((c) => c.steps.flatMap((s) => s.specs ?? []))
    .filter((l) => /hours of footage/i.test(l));
  assert.ok(lines.length > 0, "the footage-hours line is kept");
  for (const l of lines) assert.match(l, /^Coming\b/, l);
});

test("PROOF: a Coming add-on listed with no chip fails; the same entry with the chip passes", () => {
  const doc = (items) => ({
    _type: "page",
    path: "/product/probe",
    sections: [{ _type: "moduleChecklist", groups: [{ title: "Probe", items }] }],
  });
  const ids = ["video_analysis", "shop", "showcase", "operations"];
  const bare = listFaults(
    [
      doc([
        { text: "Video analysis and highlight reels" },
        { text: "Showcase studio for match clips" },
        { text: "Workforce tasks with evidence and sign-off" },
        { text: "Staff and workforce" },
      ]),
      {
        _type: "page",
        path: "/product",
        sections: [
          { _type: "platformIndex", groups: [{ items: [{ title: "Shop", href: "/x" }] }] },
        ],
      },
    ],
    ids,
  );
  for (const want of ["names video_analysis", "names showcase", "names operations", "names shop"])
    assert.ok(
      bare.some((f) => f.includes(want)),
      `missed ${want} in:\n  ${bare.join("\n  ")}`,
    );
  assert.ok(!bare.some((f) => f.includes("Staff and workforce")), "the staff page is on sale");
  assert.deepEqual(
    listFaults(
      [
        doc([
          { text: "Video analysis and highlight reels", status: "coming" },
          { title: "Shop", chip: { kind: "coming", label: "Coming" } },
        ]),
        // Shop's own page is Coming as a whole: its checklist is not marked item by item.
        { path: "/product/shop", sections: [{ groups: [{ items: [{ text: "Your shop" }] }] }] },
      ],
      ids,
    ),
    [],
  );
});

test("PROOF: a plan table that drops the Coming chip or changes the hours fails", () => {
  const table = (status, values) => ({
    _key: "probe",
    rows: [{ label: "Video hours a month", status, values }],
  });
  assert.deepEqual(allowanceFaults(table("coming", HOURS), HOURS), []);
  assert.ok(allowanceFaults(table("beta", HOURS), HOURS).some((f) => f.includes('status "beta"')));
  assert.ok(
    allowanceFaults(
      table(
        "coming",
        HOURS.map(() => "0"),
      ),
      HOURS,
    ).some((f) => f.includes("is not the price book's")),
  );
  assert.ok(allowanceFaults({ _key: "probe", rows: [] }, HOURS).length === 1);
});
