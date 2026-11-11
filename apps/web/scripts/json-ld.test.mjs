/** JSON-LD builders emit well-formed schema.org nodes. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  breadcrumbLd,
  countriesOfCurrencies,
  faqLd,
  ldPrice,
  mobileAppLd,
  offersLd,
  organizationId,
  organizationLd,
  softwareAppLd,
  websiteLd,
} from "../lib/marketing/ld.ts";

test("breadcrumb positions are 1-based and ordered", () => {
  const ld = breadcrumbLd([
    { name: "Home", url: "https://a.test/" },
    { name: "Pricing", url: "https://a.test/pricing" },
  ]);
  assert.equal(ld["@type"], "BreadcrumbList");
  assert.deepEqual(
    ld.itemListElement.map((i) => i.position),
    [1, 2],
  );
  assert.equal(ld.itemListElement[1].item, "https://a.test/pricing");
});

test("website carries context, type and language", () => {
  const ld = websiteLd({ name: "A", url: "https://a.test", inLanguage: "ar" });
  assert.equal(ld["@context"], "https://schema.org");
  assert.equal(ld["@type"], "WebSite");
  assert.equal(ld.inLanguage, "ar");
});

test("mobile app drops non-https store links", () => {
  const app = (stores) => mobileAppLd({ name: "A", description: "d", stores });
  assert.equal(app([undefined, "http://x"]).installUrl, undefined);
  assert.equal(app(["https://s.test/a"]).installUrl, "https://s.test/a");
});

const ORG = {
  name: "A",
  url: "https://a.test",
  logo: "https://a.test/logo.svg",
  description: "d",
  email: "hi@a.test",
};

const PLANS = [
  { name: "Starter", monthly: { USD: 6800, AED: 25000 } },
  { name: "Pro", monthly: { USD: 12250 } },
  { name: "Enterprise", monthly: null, fromPrice: { USD: 68100 } },
];

test("organization drops an empty sameAs", () => {
  assert.equal("sameAs" in organizationLd({ ...ORG, sameAs: [] }), false);
  assert.deepEqual(organizationLd({ ...ORG, sameAs: ["https://x.test/a"] }).sameAs, [
    "https://x.test/a",
  ]);
});

test("organization: stable @id, company, seat and area served; nothing invented (L13)", () => {
  const bare = organizationLd({ ...ORG, sameAs: [] });
  for (const key of ["@id", "legalName", "address", "areaServed", "sameAs"])
    assert.equal(key in bare, false, key);
  const full = organizationLd({
    ...ORG,
    id: organizationId("https://a.test"),
    legalName: "Figentra Technologies FZ-LLC",
    address: { addressLocality: "Ras Al Khaimah", addressCountry: "AE" },
    areaServed: ["AE", "SA", "not-a-country"],
    sameAs: ["https://x.test/a", "http://insecure.test", "javascript:alert(1)"],
  });
  assert.equal(full["@id"], "https://a.test/#organization");
  assert.equal(full.legalName, "Figentra Technologies FZ-LLC");
  assert.deepEqual(full.address, {
    "@type": "PostalAddress",
    addressLocality: "Ras Al Khaimah",
    addressCountry: "AE",
  });
  assert.deepEqual(full.areaServed, ["AE", "SA"]);
  assert.deepEqual(full.sameAs, ["https://x.test/a"]);
  // No ratings or reviews, ever.
  assert.equal(/aggregateRating|review/i.test(JSON.stringify(full)), false);
});

test("website and software application point at the organization by @id", () => {
  const id = organizationId("https://a.test");
  const site = websiteLd({ name: "A", url: "https://a.test", inLanguage: "en", publisherId: id });
  assert.deepEqual(site.publisher, { "@id": id });
  assert.equal("publisherId" in site, false);
  assert.equal(
    "publisher" in websiteLd({ name: "A", url: "https://a.test", inLanguage: "en" }),
    false,
  );
});

test("the site's organization node uses the price-book countries and configured profiles only", () => {
  const seo = readFileSync(new URL("../lib/marketing/seo.ts", import.meta.url), "utf8");
  // areaServed comes from the pricing page's regions (review C1), not the whole price book.
  assert.match(
    seo,
    /countriesOfCurrencies\(\s*\(section\?\.regions \?\? \[\]\)\.map\(\(r\) => r\.currency\),\s*MARKET_CURRENCY,?\s*\)/,
  );
  assert.equal(/PRICE_BOOK_MARKETS/.test(seo), false);
  const shell = readFileSync(new URL("../components/site/root-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /organizationLd\(settings, areaServed\)/);
  assert.match(seo, /\.\.\.SOCIAL_PROFILES, \.\.\.\(settings\.social \?\? \[\]\)\.map/);
  assert.match(seo, /legalName: LEGAL_ENTITY\.legalName/);
  const site = readFileSync(new URL("../lib/marketing/site.ts", import.meta.url), "utf8");
  assert.match(site, /legalName: "Figentra Technologies FZ-LLC"/);
  assert.match(site, /addressLocality: "Ras Al Khaimah"/);
  assert.match(site, /addressCountry: "AE"/);
});

test("areaServed names only the countries the pricing page names (review C1)", () => {
  const market = { AE: "AED", SA: "SAR", QA: "QAR", EG: "EGP", MA: "USD", TN: "USD", PK: "USD" };
  // The pricing page's regions: Gulf currencies plus "Other regions (USD)".
  assert.deepEqual(countriesOfCurrencies(["AED", "SAR", "QAR", "USD"], market), ["AE", "SA", "QA"]);
  // USD is several countries' currency: it names none. A currency of no market names none.
  assert.deepEqual(countriesOfCurrencies(["USD", "EUR"], market), []);
  // A market the page does not price (EGP here) is never listed; no duplicates.
  assert.deepEqual(countriesOfCurrencies(["AED", "AED"], market), ["AE"]);
});

test("social profiles are held back until the owner confirms them (review C2)", () => {
  const site = readFileSync(new URL("../lib/marketing/site.ts", import.meta.url), "utf8");
  const block = site.slice(site.indexOf("export const SOCIAL_PROFILE_CANDIDATES"));
  const urls = [...block.slice(0, block.indexOf("];")).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(urls.length > 0 && new Set(urls).size === urls.length);
  for (const u of urls) {
    const { protocol, hostname, pathname } = new URL(u);
    assert.equal(protocol, "https:", u);
    assert.match(
      hostname,
      /^(www\.)?(linkedin|instagram|youtube|facebook|tiktok)\.com$|^x\.com$/,
      u,
    );
    assert.match(pathname, /^\/(company\/)?@?academorix$/, u);
  }
  // The flag is off, so the published list is empty and the page carries no sameAs.
  assert.match(site, /export const SOCIAL_PROFILES_CONFIRMED: boolean = false;/);
  assert.match(
    site,
    /SOCIAL_PROFILES: readonly string\[\] = SOCIAL_PROFILES_CONFIRMED\s*\? SOCIAL_PROFILE_CANDIDATES\s*: \[\];/,
  );
  assert.equal("sameAs" in organizationLd({ ...ORG, sameAs: [] }), false);
  // Once confirmed, the list reaches the page as `sameAs`, unchanged.
  assert.deepEqual(organizationLd({ ...ORG, sameAs: urls }).sameAs, urls);
});

test("prices are decimal strings from minor units", () => {
  assert.equal(ldPrice(2900), "29");
  assert.equal(ldPrice(50), "0.50");
  assert.equal(ldPrice(12250), "122.50");
});

test("offers roll up per currency; a from-price plan carries minPrice", () => {
  const usd = offersLd(PLANS, "USD", "https://a.test/pricing");
  assert.equal(usd["@type"], "AggregateOffer");
  assert.equal(usd.lowPrice, "68");
  assert.equal(usd.highPrice, "122.50");
  assert.equal(usd.offerCount, 3);
  const enterprise = usd.offers[2];
  assert.equal(enterprise.price, undefined);
  assert.equal(enterprise.priceSpecification.minPrice, "681");
});

test("a plan missing the currency is skipped, never NaN", () => {
  const aed = offersLd(PLANS, "AED", "https://a.test/pricing");
  assert.equal(aed.offerCount, 1);
  assert.equal(aed.lowPrice, "250");
  assert.equal(aed.highPrice, "250");
});

test("no priced plan falls back to a bare Offer", () => {
  assert.deepEqual(offersLd([], "USD", "https://a.test/pricing"), {
    "@type": "Offer",
    url: "https://a.test/pricing",
    priceCurrency: "USD",
  });
});

/**
 * Required properties per schema.org type (Google rich-result rules). A builder whose node
 * lacks one fails CI here instead of silently dropping out of search results.
 */
const REQUIRED = {
  WebSite: ["name", "url"],
  BreadcrumbList: ["itemListElement"],
  ListItem: ["position", "name", "item"],
  MobileApplication: ["name", "operatingSystem", "applicationCategory"],
  FAQPage: ["mainEntity"],
  Question: ["name", "acceptedAnswer"],
  Answer: ["text"],
  Organization: ["name", "url", "logo"],
  SoftwareApplication: ["name", "operatingSystem", "applicationCategory", "offers"],
  Offer: ["url", "priceCurrency"],
  AggregateOffer: ["lowPrice", "highPrice", "priceCurrency", "offerCount"],
  UnitPriceSpecification: ["priceCurrency", "unitCode"],
  // Academy sites (apps/sites/lib/ld.ts, row 11.4); the same rules as its site-ld.test.mjs.
  SportsOrganization: ["name", "url"],
  SportsActivityLocation: ["name", "address"],
  LocalBusiness: ["name", "address"],
  PostalAddress: ["streetAddress"],
  SportsEvent: [
    "name",
    "startDate",
    "endDate",
    "eventStatus",
    "eventAttendanceMode",
    "location",
    "organizer",
  ],
  Place: ["name", "address"],
};

/** Every problem in a JSON-LD tree: unknown types, missing or empty required properties. */
function schemaErrors(node, path = "$") {
  if (Array.isArray(node)) return node.flatMap((n, i) => schemaErrors(n, `${path}[${i}]`));
  if (!node || typeof node !== "object") return [];
  const errors = [];
  const type = node["@type"];
  if (type !== undefined) {
    const required = REQUIRED[type];
    if (!required) errors.push(`${path}: unvalidated @type ${type}`);
    for (const key of required ?? []) {
      const v = node[key];
      if (v === undefined || v === "" || (Array.isArray(v) && !v.length))
        errors.push(`${path}: ${type} needs ${key}`);
    }
  }
  for (const [k, v] of Object.entries(node)) errors.push(...schemaErrors(v, `${path}.${k}`));
  return errors;
}

test("every builder emits schema.org nodes with their required properties", () => {
  const nodes = [
    websiteLd({ name: "A", url: "https://a.test", inLanguage: "en" }),
    breadcrumbLd([{ name: "Home", url: "https://a.test/" }]),
    mobileAppLd({ name: "A", description: "d", stores: [] }),
    faqLd([{ q: "Why?", a: "Because." }]),
    organizationLd({ ...ORG, sameAs: ["https://x.test/a"] }),
    softwareAppLd({
      name: "A",
      url: "https://a.test",
      description: "d",
      offers: offersLd(PLANS, "USD", "https://a.test/pricing"),
    }),
  ];
  for (const n of nodes) assert.equal(n["@context"], "https://schema.org");
  assert.deepEqual(schemaErrors(nodes), []);
});

test("the validator catches a missing required property", () => {
  assert.deepEqual(schemaErrors(faqLd([{ q: "Why?", a: "" }])), [
    "$.mainEntity[0].acceptedAnswer: Answer needs text",
  ]);
  assert.deepEqual(schemaErrors(breadcrumbLd([])), ["$: BreadcrumbList needs itemListElement"]);
});
