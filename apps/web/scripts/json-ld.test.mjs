/** JSON-LD builders emit well-formed schema.org nodes. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  breadcrumbLd,
  faqLd,
  ldPrice,
  mobileAppLd,
  offersLd,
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
