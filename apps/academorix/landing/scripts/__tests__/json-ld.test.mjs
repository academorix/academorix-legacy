/** JSON-LD builders emit well-formed schema.org nodes. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  articleLd,
  breadcrumbLd,
  countriesOfCurrencies,
  faqLd,
  ldPrice,
  mobileAppLd,
  offersLd,
  organizationId,
  organizationLd,
  SEARCH_PARAM,
  softwareAppLd,
  webPageKind,
  webPageLd,
  websiteLd,
} from "../../src/functions/marketing/ld.function.ts";
import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

// site.ts reads the company facts from `@academorix/domain` (source, through ts-resolve).
const { LEGAL_ENTITY, REGISTERED_IN, legalEntityOf } =
  await import("../../src/functions/marketing/site.function.ts");
const { FORBIDDEN } = await import("../company-name-rule.mjs");

/** The former seat, spelled out here only as a planted value the site must drop. */
const FORMER_SEAT = ["Ras", "Al", "Khaimah"].join(" ");
/** A registered address, as the facts will hold it once the new licence is issued. */
const WITH_ADDRESS = {
  legalName: "Figentra Technologies FZ-LLC",
  address: { streetAddress: "Unit 1", addressLocality: "Dubai" },
};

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
    legalName: "Example Holdings LLC",
    address: { addressLocality: "Dubai", addressCountry: "AE" },
    areaServed: ["AE", "SA", "not-a-country"],
    sameAs: ["https://x.test/a", "http://insecure.test", "javascript:alert(1)"],
  });
  assert.equal(full["@id"], "https://a.test/#organization");
  assert.equal(full.legalName, "Example Holdings LLC");
  assert.deepEqual(full.address, {
    "@type": "PostalAddress",
    addressLocality: "Dubai",
    addressCountry: "AE",
  });
  // Without a known registered address (ACA-2113) the seat is the country alone, no city.
  assert.deepEqual(
    organizationLd({ ...ORG, sameAs: [], address: { addressCountry: "AE" } }).address,
    {
      "@type": "PostalAddress",
      addressCountry: "AE",
    },
  );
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
  const seo = readFileSync(
    new URL("../../src/functions/marketing/seo.function.ts", import.meta.url),
    "utf8",
  );
  // areaServed comes from the pricing page's regions (review C1), not the whole price book.
  assert.match(
    seo,
    /countriesOfCurrencies\(\s*\(section\?\.regions \?\? \[\]\)\.map\(\(r\) => r\.currency\),\s*MARKET_CURRENCY,?\s*\)/,
  );
  assert.equal(/PRICE_BOOK_MARKETS/.test(seo), false);
  const shell = readFileSync(
    new URL("../../src/components/land/shell/root-shell.tsx", import.meta.url),
    "utf8",
  );
  assert.match(shell, /organizationLd\(settings, areaServed\)/);
  assert.match(seo, /\.\.\.SOCIAL_PROFILES, \.\.\.\(settings\.social \?\? \[\]\)\.map/);
  assert.match(seo, /legalName: entity\.legalName/);
  assert.match(seo, /legalEntityOf\(\{/);
  const site = readFileSync(
    new URL("../../src/functions/marketing/site.function.ts", import.meta.url),
    "utf8",
  );
  // The company comes from the one facts source (ACA-2113), never typed here.
  assert.match(site, /from "@academorix\/domain\/company-facts"/);
  assert.match(site, /legalName: COMPANY_FACTS\.legalName/);
  assert.match(site, /addressCountry: COMPANY_FACTS\.countryCode/);
  assert.equal(/"Figentra/.test(site), false);
  assert.doesNotMatch(site, FORBIDDEN);
  assert.match(
    seo,
    /entity\.addressLocality \? \{ addressLocality: entity\.addressLocality \} : \{\}/,
  );
});

test("the legal NAME comes from the company facts only, a Sanity name is ignored (ACA-2173)", () => {
  assert.equal(LEGAL_ENTITY.legalName, "Figentra Technologies FZ-LLC");
  // An older dataset has no object (GROQ answers null) or an unset field.
  assert.deepEqual(legalEntityOf(undefined), LEGAL_ENTITY);
  assert.deepEqual(legalEntityOf(null), LEGAL_ENTITY);
  assert.deepEqual(legalEntityOf({ legalName: undefined, addressLocality: "  " }), LEGAL_ENTITY);
  // Whatever Sanity holds as the name, typed by hand or left over from before, never wins.
  for (const stale of [
    "Example Holdings LLC",
    " Example Holdings LLC ",
    "Former Name Trading",
    "",
    null,
  ])
    assert.deepEqual(
      legalEntityOf({ legalName: stale, addressCountry: "AE" }),
      LEGAL_ENTITY,
      String(stale),
    );
  // Also when the facts hold an address: the name is still the facts', the city may come from Sanity.
  assert.deepEqual(
    legalEntityOf(
      { legalName: "Example Holdings LLC", addressLocality: "Dubai", addressCountry: "AE" },
      WITH_ADDRESS,
    ),
    { legalName: WITH_ADDRESS.legalName, addressLocality: "Dubai", addressCountry: "AE" },
  );
  // The country is still read from Sanity first, then the code value.
  assert.deepEqual(legalEntityOf({ addressCountry: "SA" }), {
    ...LEGAL_ENTITY,
    addressCountry: "SA",
  });
  // The company is "Figentra Technologies FZ-LLC" with no city until the new licence (ACA-2113).
  assert.deepEqual(LEGAL_ENTITY, {
    legalName: "Figentra Technologies FZ-LLC",
    addressCountry: "AE",
  });
});

test("the JSON-LD never reads the name from Sanity (ACA-2173)", () => {
  const seo = readFileSync(
    new URL("../../src/functions/marketing/seo.function.ts", import.meta.url),
    "utf8",
  );
  assert.equal(/settings\.legalEntity\?\.legalName/.test(seo), false);
  assert.match(seo, /legalName: entity\.legalName/);
  assert.match(seo, /parent: \{ name: entity\.legalName/);
  const site = readFileSync(
    new URL("../../src/functions/marketing/site.function.ts", import.meta.url),
    "utf8",
  );
  assert.match(site, /legalName: facts\.legalName/);
});

test("while the company facts hold no address, a Sanity city never reaches the JSON-LD (ACA-2113)", () => {
  // The live dataset may still carry the former seat in `siteSettings.legalEntity`.
  const entity = legalEntityOf({
    legalName: "Figentra Technologies FZ-LLC",
    addressLocality: FORMER_SEAT,
    addressCountry: "AE",
  });
  assert.deepEqual(entity, { legalName: "Figentra Technologies FZ-LLC", addressCountry: "AE" });
  // Built as `seo.ts` `organizationLd` builds it from the entity.
  const ld = organizationLd({
    ...ORG,
    sameAs: [],
    legalName: entity.legalName,
    address: {
      ...(entity.addressLocality ? { addressLocality: entity.addressLocality } : {}),
      addressCountry: entity.addressCountry,
    },
    parent: { name: entity.legalName },
  });
  const json = JSON.stringify(ld);
  assert.equal(json.includes("addressLocality"), false);
  assert.doesNotMatch(json, FORBIDDEN);
  assert.doesNotMatch(json, /\bRAK\b/i);
  assert.deepEqual(ld.address, { "@type": "PostalAddress", addressCountry: "AE" });
});

test("the company facts hold no address: no Registered in row and no city (ACA-2113)", () => {
  assert.deepEqual(REGISTERED_IN, []);
  assert.equal("addressLocality" in LEGAL_ENTITY, false);
  for (const file of [
    "../../src/constants/marketing/content/docs/about.constant.ts",
    "../../src/constants/marketing/content/docs/land/company.constant.ts",
  ]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    // The address rows come only from the facts (`REGISTERED_IN`), never typed.
    assert.match(src, /\.\.\.REGISTERED_IN\]/, file);
    assert.equal(/"Registered in"/.test(src), false, file);
  }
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
  const site = readFileSync(
    new URL("../../src/functions/marketing/site.function.ts", import.meta.url),
    "utf8",
  );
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
    parent: { name: "Figentra Technologies FZ-LLC", sameAs: parent },
  });
  assert.deepEqual(ld.sameAs, brand);
  assert.deepEqual(ld.parentOrganization.sameAs, parent);
  const seo = readFileSync(
    new URL("../../src/functions/marketing/seo.function.ts", import.meta.url),
    "utf8",
  );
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
    legalName: "Figentra Technologies FZ-LLC",
    sameAs: ["https://www.instagram.com/academorix"],
    parent: {
      name: "Figentra Technologies FZ-LLC",
      sameAs: ["https://www.linkedin.com/company/example-parent", "http://insecure.test"],
    },
  });
  assert.equal(ld.name, ORG.name);
  assert.equal(ld.legalName, "Figentra Technologies FZ-LLC");
  // The company's own page sits on the parent node, never in the brand's sameAs.
  assert.deepEqual(ld.sameAs, ["https://www.instagram.com/academorix"]);
  assert.deepEqual(ld.parentOrganization, {
    "@type": "Organization",
    "@id": "https://a.test/#company",
    name: "Figentra Technologies FZ-LLC",
    sameAs: ["https://www.linkedin.com/company/example-parent"],
  });
  assert.notEqual(ld.parentOrganization["@id"], ld["@id"]);
  // Without a company page yet, the parent is named and carries no sameAs.
  const bare = organizationLd({
    ...ORG,
    sameAs: [],
    parent: { name: "Figentra Technologies FZ-LLC" },
  });
  assert.deepEqual(bare.parentOrganization, {
    "@type": "Organization",
    name: "Figentra Technologies FZ-LLC",
  });
  assert.equal("parentOrganization" in organizationLd({ ...ORG, sameAs: [] }), false);
  const seo = readFileSync(
    new URL("../../src/functions/marketing/seo.function.ts", import.meta.url),
    "utf8",
  );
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
  // The website's search (ACA-2482): the WebSite's SearchAction and its target.
  SearchAction: ["target", "query-input"],
  EntryPoint: ["urlTemplate"],
  BreadcrumbList: ["itemListElement"],
  ListItem: ["position", "name", "item"],
  MobileApplication: ["name", "operatingSystem", "applicationCategory"],
  FAQPage: ["mainEntity"],
  WebPage: ["name", "url", "inLanguage"],
  AboutPage: ["name", "url", "inLanguage"],
  ContactPage: ["name", "url", "inLanguage"],
  Article: ["headline", "datePublished", "author", "publisher"],
  Person: ["name"],
  Question: ["name", "acceptedAnswer"],
  Answer: ["text"],
  Organization: ["name", "url", "logo"],
  SoftwareApplication: ["name", "operatingSystem", "applicationCategory", "offers"],
  Offer: ["url", "priceCurrency"],
  AggregateOffer: ["lowPrice", "highPrice", "priceCurrency", "offerCount"],
  UnitPriceSpecification: ["priceCurrency", "unitCode"],
  // Academy sites (apps/sites/sites/src/functions/ld.function.ts, row 11.4); the same rules as its site-ld.test.mjs.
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
    webPageLd({
      name: "A",
      url: "https://a.test/x",
      inLanguage: "en",
      siteUrl: "https://a.test",
      siteName: "A",
    }),
    articleLd({
      headline: "H",
      url: "https://a.test/r/h",
      inLanguage: "en",
      datePublished: "2026-11-01",
      authorName: "Sam Writer",
      publisherName: "A",
      publisherId: "https://a.test/#organization",
    }),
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

test("pages are typed by their path: About and Contact, every other page a WebPage (SEO-T15)", () => {
  assert.equal(webPageKind("/about"), "AboutPage");
  assert.equal(webPageKind("/about/"), "AboutPage");
  assert.equal(webPageKind("/contact"), "ContactPage");
  assert.equal(webPageKind("/pricing"), "WebPage");
  assert.equal(webPageKind("/"), "WebPage");
  assert.equal(webPageKind("/about/facts"), "WebPage", "only the About page itself");
});

test("the page node names its site and publisher, and carries only what the page says", () => {
  const ld = webPageLd({
    kind: "ContactPage",
    name: "Contact",
    url: "https://a.test/contact",
    inLanguage: "ar",
    siteUrl: "https://a.test",
    siteName: "A",
    publisherId: "https://a.test/#organization",
  });
  assert.equal(ld["@type"], "ContactPage");
  assert.equal(ld["@id"], "https://a.test/contact#webpage");
  assert.deepEqual(ld.isPartOf, { "@type": "WebSite", name: "A", url: "https://a.test" });
  assert.deepEqual(ld.publisher, { "@id": "https://a.test/#organization" });
  assert.ok(!("description" in ld), "no description when the page has none");
  assert.equal(
    webPageLd({ name: "N", url: "https://a.test/n", inLanguage: "en", siteUrl: "https://a.test" })[
      "@type"
    ],
    "WebPage",
  );
});

test("an article names its author and picture honestly", () => {
  const base = {
    headline: "H",
    url: "https://a.test/r/h",
    inLanguage: "en",
    datePublished: "2026-11-01",
    publisherName: "Academorix",
  };
  const byPerson = articleLd({
    ...base,
    authorName: "Sam Writer",
    image: ["https://a.test/og.png"],
  });
  assert.deepEqual(byPerson.author, { "@type": "Person", name: "Sam Writer" });
  assert.deepEqual(byPerson.image, ["https://a.test/og.png"]);
  assert.equal(byPerson.dateModified, "2026-11-01", "modified defaults to published");
  // The site's own name, or nobody, is the organisation; a non-https or missing picture is left out.
  for (const authorName of ["Academorix", "academorix", "  ", undefined]) {
    assert.deepEqual(articleLd({ ...base, authorName }).author, {
      "@type": "Organization",
      name: "Academorix",
    });
    assert.deepEqual(
      articleLd({ ...base, authorName, publisherId: "https://a.test/#organization" }).author,
      {
        "@id": "https://a.test/#organization",
      },
    );
  }
  const bare = articleLd({ ...base, image: ["http://a.test/x.png", undefined] });
  assert.ok(!("image" in bare), "no guessed picture");
  assert.deepEqual(articleLd({ ...base, dateModified: "2026-11-05" }).dateModified, "2026-11-05");
});

test("every document page carries its own typed node, with the one Organization as publisher (SEO-T15)", () => {
  const route = readFileSync(
    new URL("../../src/components/land/page-route.tsx", import.meta.url),
    "utf8",
  );
  assert.match(route, /<DocPageLd doc=\{doc\} locale=\{locale\} \/>/);
  assert.match(route, /kind: webPageKind\(path\)/);
  assert.match(route, /publisherId: organizationId\(SITE_URL\)/);
  // The same language tag as the WebSite node (`htmlLang`), not the bare route locale.
  assert.match(route, /inLanguage: LOCALE_META\[locale\]\.htmlLang/);
});

/**
 * Every `@type` the marketing site's sources write (lib, components, app) is a type the REQUIRED
 * table validates (SEO-T01): a new node type cannot reach the site before its required properties
 * are listed. A `"@type": o.kind ?? "WebPage"` counts its literal fallback; the typed page kinds
 * are listed too. The academy sites run the same scan in apps/sites/sites/scripts/__tests__/site-ld.test.mjs.
 * The WebSite's `SearchAction` targets the website's search page (ACA-2482, lib/marketing/ld.ts).
 */
test("every JSON-LD @type the marketing site emits has its required properties validated", () => {
  const found = new Map();
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(new URL(`${dir}/`, import.meta.url), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const path = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(path);
      } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name)) {
        const src = readFileSync(new URL(path, import.meta.url), "utf8");
        for (const m of src.matchAll(/"@type":[^,\n{}]*?"([A-Z][A-Za-z]+)"/g))
          found.set(m[1], path);
      }
    }
  };
  for (const r of [
    "../../src/functions",
    "../../src/constants",
    "../../src/components",
    "../../src/app",
  ])
    walk(r);
  for (const page of ["/about", "/contact", "/pricing"])
    found.set(webPageKind(page), "webPageKind");
  for (const t of [
    "WebSite",
    "Organization",
    "SoftwareApplication",
    "Article",
    "WebPage",
    "SearchAction",
    "EntryPoint",
  ])
    assert.ok(found.has(t), `the scan sees ${t}`);
  const missing = [...found].filter(([t]) => !(t in REQUIRED)).map(([t, f]) => `${t} (${f})`);
  assert.deepEqual(missing, [], "add each type to REQUIRED with its required properties");
});

// --- ACA-2482: the WebSite's SearchAction -----------------------------------------------------------

test("the WebSite names the website's search page as its SearchAction target (ACA-2482)", () => {
  const ld = websiteLd({
    name: "A",
    url: "https://a.test",
    inLanguage: "ar",
    publisherId: organizationId("https://a.test"),
    searchUrl: "https://a.test/ar/search",
  });
  assert.equal(SEARCH_PARAM, "q");
  assert.deepEqual(ld.potentialAction, {
    "@type": "SearchAction",
    target: {
      "@type": "EntryPoint",
      urlTemplate: "https://a.test/ar/search?q={search_term_string}",
    },
    "query-input": "required name=search_term_string",
  });
  assert.equal("searchUrl" in ld, false);
  assert.deepEqual(schemaErrors(ld), []);
});

test("no SearchAction without an https search page (ACA-2482)", () => {
  const base = { name: "A", url: "https://a.test", inLanguage: "en" };
  assert.equal("potentialAction" in websiteLd(base), false);
  for (const searchUrl of ["http://a.test/search", "javascript:alert(1)", "/search", ""])
    assert.equal("potentialAction" in websiteLd({ ...base, searchUrl }), false, searchUrl);
});

test("every page's WebSite node points at the search page in the visited language (ACA-2482)", () => {
  const shell = readFileSync(
    new URL("../../src/components/land/shell/root-shell.tsx", import.meta.url),
    "utf8",
  );
  assert.match(shell, /searchUrl: absoluteUrl\(localePath\(SEARCH_PATH, locale\)\)/);
  const search = readFileSync(
    new URL("../../src/functions/marketing/search.function.ts", import.meta.url),
    "utf8",
  );
  assert.match(search, /export const SEARCH_PATH = "\/search";/);
  // The page that answers it: `/search`, reading `?q=` (the field's name and the route's).
  const page = readFileSync(
    new URL("../../src/app/[locale]/search/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /searchRoute\(\)/);
  const route = readFileSync(
    new URL("../../src/components/land/routes/search-route.tsx", import.meta.url),
    "utf8",
  );
  assert.match(route, /\(await searchParams\)\.q/);
  const form = readFileSync(
    new URL("../../src/components/land/sections/flows/site-search-form.tsx", import.meta.url),
    "utf8",
  );
  assert.match(form, /name="q"/);
  assert.match(form, /method="get"/);
});
