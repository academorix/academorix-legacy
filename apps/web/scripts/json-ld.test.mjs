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
import { LEGAL_ENTITY, legalEntityOf } from "../lib/marketing/site.ts";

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
    legalName: "Figentra Technologies LLC",
    address: { addressLocality: "Ras Al Khaimah", addressCountry: "AE" },
    areaServed: ["AE", "SA", "not-a-country"],
    sameAs: ["https://x.test/a", "http://insecure.test", "javascript:alert(1)"],
  });
  assert.equal(full["@id"], "https://a.test/#organization");
  assert.equal(full.legalName, "Figentra Technologies LLC");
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
  const shell = readFileSync(
    new URL("../components/land/shell/root-shell.tsx", import.meta.url),
    "utf8",
  );
  assert.match(shell, /organizationLd\(settings, areaServed\)/);
  assert.match(seo, /\.\.\.SOCIAL_PROFILES, \.\.\.\(settings\.social \?\? \[\]\)\.map/);
  assert.match(seo, /legalName: entity\.legalName/);
  assert.match(seo, /legalEntityOf\(\{/);
  const site = readFileSync(new URL("../lib/marketing/site.ts", import.meta.url), "utf8");
  assert.match(site, /legalName: "Figentra Technologies LLC"/);
  assert.match(site, /addressLocality: "Ras Al Khaimah"/);
  assert.match(site, /addressCountry: "AE"/);
});

test("the legal entity comes from the site settings, field by field, with the code value as fallback", () => {
  assert.equal(LEGAL_ENTITY.legalName, "Figentra Technologies LLC");
  // An older dataset has no object (GROQ answers null) or an unset field.
  assert.deepEqual(legalEntityOf(undefined), LEGAL_ENTITY);
  assert.deepEqual(legalEntityOf(null), LEGAL_ENTITY);
  assert.deepEqual(legalEntityOf({ legalName: undefined, addressLocality: "  " }), LEGAL_ENTITY);
  assert.deepEqual(
    legalEntityOf({
      legalName: " Example Holdings LLC ",
      addressLocality: "Dubai",
      addressCountry: "AE",
    }),
    { legalName: "Example Holdings LLC", addressLocality: "Dubai", addressCountry: "AE" },
  );
  assert.deepEqual(legalEntityOf({ legalName: "Example Holdings LLC" }), {
    ...LEGAL_ENTITY,
    legalName: "Example Holdings LLC",
  });
  // The company is never the retired free-zone form.
  assert.equal(/FZ-?LLC|RAKEZ/i.test(JSON.stringify(LEGAL_ENTITY)), false);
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

const listOf = (source, name) => {
  const block = source.slice(source.indexOf(`export const ${name}`));
  return [...block.slice(0, block.indexOf("];")).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
};

test("sameAs publishes exactly the profiles the owner confirmed: Instagram and TikTok", () => {
  const site = readFileSync(new URL("../lib/marketing/site.ts", import.meta.url), "utf8");
  assert.deepEqual(listOf(site, "SOCIAL_PROFILES"), [
    "https://www.instagram.com/academorix",
    "https://www.tiktok.com/@academorix",
  ]);
  // No X or YouTube URL is written anywhere in the config.
  assert.equal(/"https:\/\/(www\.)?(x|twitter|youtube)\.com/.test(site), false);
  // The parent company's pages are exactly the two the owner sent, in the www form.
  const parent = listOf(site, "PARENT_COMPANY_PROFILES");
  assert.deepEqual(parent, [
    "https://www.linkedin.com/company/figentra",
    "https://www.facebook.com/figentra",
  ]);
  // The two lists never overlap, and LinkedIn / Facebook appear only as the company's pages.
  const brand = listOf(site, "SOCIAL_PROFILES");
  assert.equal(
    brand.some((u) => parent.includes(u)),
    false,
  );
  assert.equal(
    brand.some((u) => /linkedin\.com|facebook\.com|figentra/.test(u)),
    false,
  );
  assert.deepEqual(
    [...site.matchAll(/"(https:\/\/www\.(?:linkedin|facebook)\.com\/[^"]+)"/g)].map((m) => m[1]),
    parent,
  );
  // On the page: the company's pages sit on the parent node, never in the brand's sameAs.
  const ld = organizationLd({
    ...ORG,
    sameAs: brand,
    parent: { name: "Figentra Technologies LLC", sameAs: parent },
  });
  assert.deepEqual(ld.sameAs, brand);
  assert.deepEqual(ld.parentOrganization.sameAs, parent);
  const seo = readFileSync(new URL("../lib/marketing/seo.ts", import.meta.url), "utf8");
  assert.equal(
    /SOCIAL_PROFILES, \.\.\.PARENT_COMPANY_PROFILES|PARENT_COMPANY_PROFILES,\s*\.\.\.SOCIAL/.test(
      seo,
    ),
    false,
  );
  assert.equal(
    seo.match(/PARENT_COMPANY_PROFILES/g).length,
    2,
    "imported once, used once (the parent)",
  );
  const urls = listOf(site, "SOCIAL_PROFILES");
  assert.deepEqual(organizationLd({ ...ORG, sameAs: urls }).sameAs, urls);
});

test("the brand is the node, the company its legal name and parentOrganization", () => {
  const id = organizationId("https://a.test");
  const ld = organizationLd({
    ...ORG,
    id,
    legalName: "Figentra Technologies LLC",
    sameAs: ["https://www.instagram.com/academorix"],
    parent: {
      name: "Figentra Technologies LLC",
      sameAs: ["https://www.linkedin.com/company/example-parent", "http://insecure.test"],
    },
  });
  assert.equal(ld.name, ORG.name);
  assert.equal(ld.legalName, "Figentra Technologies LLC");
  // The company's own page sits on the parent node, never in the brand's sameAs.
  assert.deepEqual(ld.sameAs, ["https://www.instagram.com/academorix"]);
  assert.deepEqual(ld.parentOrganization, {
    "@type": "Organization",
    "@id": "https://a.test/#company",
    name: "Figentra Technologies LLC",
    sameAs: ["https://www.linkedin.com/company/example-parent"],
  });
  assert.notEqual(ld.parentOrganization["@id"], ld["@id"]);
  // Without a company page yet, the parent is named and carries no sameAs.
  const bare = organizationLd({
    ...ORG,
    sameAs: [],
    parent: { name: "Figentra Technologies LLC" },
  });
  assert.deepEqual(bare.parentOrganization, {
    "@type": "Organization",
    name: "Figentra Technologies LLC",
  });
  assert.equal("parentOrganization" in organizationLd({ ...ORG, sameAs: [] }), false);
  const seo = readFileSync(new URL("../lib/marketing/seo.ts", import.meta.url), "utf8");
  assert.match(seo, /parent: \{ name: entity\.legalName, sameAs: PARENT_COMPANY_PROFILES \}/);
});

test("prices are decimal strings from minor units", () => {
  assert.equal(ldPrice(2900, "AED"), "29");
  assert.equal(ldPrice(50, "AED"), "0.50");
  assert.equal(ldPrice(12250, "USD"), "122.50");
});

test("three-decimal currencies use their own exponent (1 KWD = 1000 fils)", () => {
  assert.equal(ldPrice(29000, "KWD"), "29");
  assert.equal(ldPrice(12500, "BHD"), "12.500");
  assert.equal(ldPrice(5, "OMR"), "0.005");
  assert.equal(ldPrice(12250, "kwd"), "12.250");
});

test("a KWD plan's offer is not ten times too high", () => {
  const kwd = offersLd([{ name: "Starter", monthly: { KWD: 29000 } }], "KWD", "https://a.test/p");
  assert.equal(kwd.offers[0].price, "29");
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
