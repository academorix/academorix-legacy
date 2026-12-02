/** Row 11.4: the academy site's JSON-LD (organization, location, breadcrumbs, events); SEO-T16: programmes, trials. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  academyFacts,
  academyLd,
  breadcrumbLd,
  coursesLd,
  eventsLd,
  eventsWithFacts,
  ldJson,
  ldPrice,
  pageTrail,
  trialEventsLd,
  typicalAgeRange,
  SEARCH_PARAM,
  websiteId,
  websiteLd,
} from "../../src/functions/ld.function.ts";
import { faqLd as v2FaqLd, placesLd as v2PlacesLd } from "../../src/functions/v2-view.function.ts";

const site = (sections, pages = []) => ({
  defaultLocale: "en",
  menus: { header: [], footer: [] },
  pages: [{ path: "/", title: { en: "Falcons" }, sections }, ...pages],
  seo: { description: { en: "Football for ages 5-16", ar: "كرة القدم" } },
});

const ORIGIN = "https://falcons.example";
const abs = (path) => `${ORIGIN}${path}`;

const CONTACT = {
  kind: "contact",
  email: "hi@falcons.example",
  phone: "+971 4 000 0000",
  address: { en: "12 Al Wasl Road" },
  city: { en: "Dubai", ar: "دبي" },
  region: { en: "Dubai" },
  postalCode: "00000",
  country: "AE",
  social: ["https://instagram.com/falcons", "http://not-https.example", "javascript:alert(1)"],
};

const academy = (sections, locale = "ar") =>
  academyLd({
    name: "Falcons FC",
    logo: "https://cdn.example/logo.png",
    origin: ORIGIN,
    url: `${ORIGIN}/`,
    locale,
    site: site(sections),
  });

const EVENT = {
  type: "trial",
  title: { en: "Under-12 trial day" },
  description: { en: "Bring boots and water." },
  startsAt: "2026-11-20T17:00",
  endsAt: "2026-11-20T18:30",
  venue: { en: "Al Wasl Sports Club" },
  address: { en: "12 Al Wasl Road" },
  city: { en: "Dubai" },
  country: "AE",
  price: { amountMinor: 15000, currency: "AED" },
  bookingUrl: "/trials",
};

const events = (items) =>
  eventsLd({
    events: items,
    organizer: { name: "Falcons FC", origin: ORIGIN, url: `${ORIGIN}/` },
    pageUrl: `${ORIGIN}/events`,
    abs,
    locale: "en",
    fallback: "en",
  });

test("a SportsOrganization with the first contact section's details", () => {
  const [org, location] = academy([{ kind: "hero", title: { en: "Falcons" } }, CONTACT]);
  assert.equal(org["@context"], "https://schema.org");
  assert.equal(org["@type"], "SportsOrganization");
  assert.equal(org["@id"], "https://falcons.example/#organization");
  assert.equal(org.name, "Falcons FC");
  assert.equal(org.url, "https://falcons.example/");
  assert.equal(org.logo, "https://cdn.example/logo.png");
  assert.equal(org.description, "كرة القدم");
  assert.equal(org.email, "hi@falcons.example");
  assert.equal(org.telephone, "+971 4 000 0000");
  assert.deepEqual(org.address, {
    "@type": "PostalAddress",
    streetAddress: "12 Al Wasl Road", // falls back to the default language
    addressLocality: "دبي",
    addressRegion: "Dubai",
    postalCode: "00000",
    addressCountry: "AE",
  });
  assert.deepEqual(org.sameAs, ["https://instagram.com/falcons"]); // https only
  assert.deepEqual(org.location, { "@id": location["@id"] });
});

test("an academy with a street address is also a SportsActivityLocation", () => {
  const [org, location] = academy([CONTACT]);
  assert.equal(location["@type"], "SportsActivityLocation");
  assert.equal(location["@id"], "https://falcons.example/#location");
  assert.equal(location.name, "Falcons FC");
  assert.equal(location.image, "https://cdn.example/logo.png");
  assert.equal(location.telephone, "+971 4 000 0000");
  assert.deepEqual(location.address, org.address);
  assert.deepEqual(location.parentOrganization, { "@id": org["@id"] });
});

test("the location links a map search for its published address (SEO-T08)", () => {
  const [, location] = academy([CONTACT]);
  const url = new URL(location.hasMap);
  assert.equal(url.origin + url.pathname, "https://www.google.com/maps/search/");
  assert.equal(url.searchParams.get("api"), "1");
  assert.equal(url.searchParams.get("query"), "12 Al Wasl Road, دبي, Dubai, 00000, AE");
  // No street address: no location node, so no map link to a guessed place.
  const nodes = academy([{ kind: "contact", city: { en: "Dubai" } }]);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].hasMap, undefined);
});

test("missing details are left out, never empty; no address means no location node", () => {
  const nodes = academyLd({
    name: "A",
    logo: null,
    origin: "https://a.example",
    url: "https://a.example/",
    locale: "en",
    site: { ...site([{ kind: "contact", email: "a@a.example", city: { en: "Dubai" } }]), seo: {} },
  });
  assert.equal(nodes.length, 1);
  assert.deepEqual(Object.keys(nodes[0]).sort(), [
    "@context",
    "@id",
    "@type",
    "email",
    "name",
    "url",
  ]);
});

test("a subpage's trail runs from home through the ancestors that are pages", () => {
  const doc = site(
    [],
    [
      { path: "/about", title: { en: "About" }, sections: [] },
      { path: "/about/coaches", title: { en: "Coaches", ar: "المدربون" }, sections: [] },
      { path: "/camps/summer", title: { en: "Summer camp" }, sections: [] },
    ],
  );
  const trail = (path) => pageTrail({ site: doc, path, locale: "ar", abs, home: "Home" });
  assert.deepEqual(trail("/"), []);
  assert.deepEqual(trail("/about/coaches"), [
    { name: "Falcons", url: "https://falcons.example/" },
    { name: "About", url: "https://falcons.example/about" },
    { name: "المدربون", url: "https://falcons.example/about/coaches" },
  ]);
  // `/camps` is not a page: the trail skips it rather than link to a 404.
  assert.deepEqual(
    trail("/camps/summer").map((c) => c.url),
    ["https://falcons.example/", "https://falcons.example/camps/summer"],
  );
  const ld = breadcrumbLd(trail("/about/coaches"));
  assert.equal(ld["@type"], "BreadcrumbList");
  assert.deepEqual(
    ld.itemListElement.map((i) => i.position),
    [1, 2, 3],
  );
  assert.equal(ld.itemListElement[2].item, "https://falcons.example/about/coaches");
});

test("prices are decimal strings from minor units, per currency", () => {
  assert.equal(ldPrice(15000, "AED"), "150");
  assert.equal(ldPrice(50, "USD"), "0.50");
  assert.equal(ldPrice(12500, "KWD"), "12.500");
  assert.equal(ldPrice(0, "AED"), "0");
});

test("a SportsEvent per event, with place, organizer and offer", () => {
  const [ld] = events([EVENT]);
  assert.equal(ld["@context"], "https://schema.org");
  assert.equal(ld["@type"], "SportsEvent");
  assert.equal(ld.name, "Under-12 trial day");
  assert.equal(ld.startDate, "2026-11-20T17:00");
  assert.equal(ld.endDate, "2026-11-20T18:30");
  assert.equal(ld.eventStatus, "https://schema.org/EventScheduled");
  assert.equal(ld.eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
  assert.deepEqual(ld.location, {
    "@type": "Place",
    name: "Al Wasl Sports Club",
    address: {
      "@type": "PostalAddress",
      streetAddress: "12 Al Wasl Road",
      addressLocality: "Dubai",
      addressCountry: "AE",
    },
  });
  assert.deepEqual(ld.organizer, {
    "@type": "SportsOrganization",
    "@id": "https://falcons.example/#organization",
    name: "Falcons FC",
    url: "https://falcons.example/",
  });
  assert.equal(ld.url, "https://falcons.example/trials");
  assert.deepEqual(ld.offers, {
    "@type": "Offer",
    url: "https://falcons.example/trials",
    price: "150",
    priceCurrency: "AED",
    availability: "https://schema.org/InStock",
  });
});

test("an unpriced event has no offer; a cancelled one says so; no link means the page", () => {
  const [ld] = events([{ ...EVENT, price: null, bookingUrl: null, cancelled: true }]);
  assert.equal("offers" in ld, false);
  assert.equal(ld.eventStatus, "https://schema.org/EventCancelled");
  assert.equal(ld.url, "https://falcons.example/events");
  const [external] = events([{ ...EVENT, bookingUrl: "https://book.example/t" }]);
  assert.equal(external.url, "https://book.example/t");
  const [unsafe] = events([{ ...EVENT, bookingUrl: "javascript:alert(1)" }]);
  assert.equal(unsafe.url, "https://falcons.example/events");
});

test("an event without a name, venue or street address emits nothing", () => {
  assert.deepEqual(events([{ ...EVENT, title: {} }]), []);
  assert.deepEqual(events([{ ...EVENT, venue: {} }]), []);
  assert.deepEqual(events([{ ...EVENT, address: {} }]), []);
});

test("ld+json text can never close the script tag", () => {
  const out = ldJson({ name: "</script><script>alert(1)</script>" });
  assert.equal(out.includes("<"), false);
  assert.equal(JSON.parse(out).name, "</script><script>alert(1)</script>");
});

/**
 * Required properties per schema.org type (Google rich-result rules), the same check as
 * apps/academorix/landing/scripts/__tests__/json-ld.test.mjs. A node that lacks one, or a type nobody listed here, fails
 * CI instead of silently dropping out of search results.
 */
const REQUIRED = {
  SportsOrganization: ["name", "url"],
  SportsActivityLocation: ["name", "address"],
  LocalBusiness: ["name", "address"],
  PostalAddress: ["streetAddress"],
  BreadcrumbList: ["itemListElement"],
  ListItem: ["position", "name", "item"],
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
  Course: ["name", "provider"],
  CourseInstance: ["courseMode"],
  Schedule: ["repeatFrequency", "byDay", "startTime", "endTime"],
  PeopleAudience: [],
  GeoCoordinates: ["latitude", "longitude"],
  Offer: ["url", "price", "priceCurrency"],
  UnitPriceSpecification: ["price", "priceCurrency"],
  // The v2 theme's own nodes (src/functions/v2-view.function.ts): the FAQ block; a branch pin is GeoCoordinates above.
  FAQPage: ["mainEntity"],
  Question: ["name", "acceptedAnswer"],
  Answer: ["text"],
  // The home page's site node and its search (ACA-2482).
  WebSite: ["name", "url", "potentialAction"],
  SearchAction: ["target", "query-input"],
  EntryPoint: ["urlTemplate"],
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
    ...academy([CONTACT], "en"),
    ...academy([], "en"),
    breadcrumbLd([
      { name: "Home", url: "https://falcons.example/" },
      { name: "About", url: "https://falcons.example/about" },
    ]),
    ...events([EVENT, { ...EVENT, price: null, cancelled: true }]),
  ];
  assert.equal(nodes.length, 6);
  for (const n of nodes) assert.equal(n["@context"], "https://schema.org");
  assert.deepEqual(schemaErrors(nodes), []);
});

test("the validator catches a missing required property and an unlisted type", () => {
  assert.deepEqual(schemaErrors(breadcrumbLd([])), ["$: BreadcrumbList needs itemListElement"]);
  const [ld] = events([EVENT]);
  assert.deepEqual(schemaErrors({ ...ld, location: { "@type": "Place", name: "Pitch 1" } }), [
    "$.location: Place needs address",
  ]);
  assert.deepEqual(schemaErrors({ "@type": "Event", name: "x" }), ["$: unvalidated @type Event"]);
});

const LIVE = {
  timeZone: "Asia/Dubai",
  sections: [
    {
      sectionId: "b1",
      kind: "branches",
      items: [
        {
          key: "brAAAA",
          label: { en: "Al Wasl" },
          location: { lat: 25.2048, lng: 55.2708 },
          address: { en: "12 Al Wasl Road" },
          sports: ["football"],
        },
      ],
    },
    {
      sectionId: "p1",
      kind: "programmes",
      items: [
        { key: "pgA", minAge: 6, maxAge: 9, sports: ["football", "track_and_field"] },
        { key: "pgB", minAge: 10, maxAge: 14, sports: ["football"] },
      ],
    },
    // Coaches and trials never feed the academy's facts.
    { sectionId: "c1", kind: "coaches", items: [{ key: "stfA", sports: ["tennis"] }] },
  ],
};

const programmes = (...items) => ({
  sections: [{ sectionId: "p1", kind: "programmes", items }],
});

test("a sport key the registry doesn't know stays out of the JSON-LD, as it stays off the page", () => {
  const known = new Set(["football", "track_and_field"]);
  const live = {
    sections: [
      {
        sectionId: "b1",
        kind: "branches",
        items: [{ key: "brA", label: { en: "A" }, sports: ["football", "curling"] }],
      },
      {
        sectionId: "p1",
        kind: "programmes",
        items: [{ key: "pgA", sports: ["curling", "track_and_field"] }],
      },
    ],
  };
  assert.deepEqual(academyFacts(live, (k) => known.has(k)).sports, ["football", "track and field"]);
  // The page passes the sport registry's own list (src/functions/registry-sport.function.ts).
  const sites = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const page = readFileSync(
    join(sites, "src", "app", "[locale]", "[[...path]]", "page.tsx"),
    "utf8",
  );
  assert.match(
    page,
    /import \{ isRegistrySport \} from "@\/src\/functions\/registry-sport\.function";/,
  );
  assert.match(page, /academyFacts\(live, isRegistrySport\)/);
  assert.match(
    readFileSync(join(sites, "src", "functions", "registry-sport.function.ts"), "utf8"),
    /isRegistrySport = \(key: string\): boolean =>\s*\(REGISTRY_SPORTS as readonly string\[\]\)\.includes\(key\)/,
  );
});

test("the live data's sports, ages and pin, the pin from one branch only (A1)", () => {
  const facts = academyFacts(LIVE);
  assert.deepEqual(facts.sports, ["football", "track and field"]);
  assert.deepEqual(facts.ages, { min: 6, max: 14 });
  assert.deepEqual(facts.geo, { lat: 25.2048, lng: 55.2708 });
  // Two branches: no single pin to put on the academy's one location.
  const two = academyFacts({
    sections: [
      {
        sectionId: "b1",
        kind: "branches",
        items: [
          { key: "a", location: { lat: 25.2, lng: 55.3 } },
          { key: "b", location: { lat: 25.1, lng: 55.4 } },
        ],
      },
    ],
  });
  assert.equal(two.geo, null);
  assert.deepEqual(academyFacts(null), { sports: [], ages: null, geo: null });
});

test("an open-ended programme leaves the age range open on that side (A1)", () => {
  // From 18 with no top, next to programmes capped at 12: 6 to 12 would leave the adults out.
  assert.deepEqual(
    academyFacts(
      programmes(
        { key: "a", minAge: 6, maxAge: 9 },
        { key: "b", minAge: 10, maxAge: 12 },
        { key: "c", minAge: 18 },
      ),
    ).ages,
    { min: 6, max: null },
  );
  // Up to 12 with no bottom: no lower limit is claimed.
  assert.deepEqual(
    academyFacts(programmes({ key: "a", minAge: 6, maxAge: 9 }, { key: "b", maxAge: 12 })).ages,
    { min: null, max: 12 },
  );
  // Open on both sides, or no ages at all: no range.
  assert.equal(
    academyFacts(programmes({ key: "a", minAge: 18 }, { key: "b", maxAge: 12 })).ages,
    null,
  );
  assert.equal(academyFacts(programmes({ key: "a" })).ages, null);
  // A programme that names no age says nothing, so it does not widen or narrow the range.
  assert.deepEqual(
    academyFacts(programmes({ key: "a", minAge: 6, maxAge: 9 }, { key: "b" })).ages,
    {
      min: 6,
      max: 9,
    },
  );
});

test("no opening hours are emitted: the live data has none, a programme's slots are its schedule (A1)", () => {
  const withSlots = {
    sections: [
      {
        sectionId: "b1",
        kind: "branches",
        items: [
          {
            key: "a",
            location: { lat: 25.2, lng: 55.3 },
            slots: [{ weekday: 1, start: "16:00", end: "20:00" }],
          },
        ],
      },
    ],
  };
  assert.equal("hours" in academyFacts(withSlots), false);
  const [, location] = academyLd({
    name: "Falcons FC",
    logo: null,
    origin: ORIGIN,
    url: `${ORIGIN}/`,
    locale: "en",
    site: site([CONTACT]),
    facts: academyFacts(withSlots),
  });
  assert.equal("openingHoursSpecification" in location, false);
});

test("the organization carries sports and ages, the location its pin (A1)", () => {
  const [org, location] = academyLd({
    name: "Falcons FC",
    logo: null,
    origin: ORIGIN,
    url: `${ORIGIN}/`,
    locale: "en",
    site: site([CONTACT]),
    facts: academyFacts(LIVE),
  });
  assert.deepEqual(org.sport, ["football", "track and field"]);
  assert.deepEqual(org.audience, {
    "@type": "PeopleAudience",
    suggestedMinAge: 6,
    suggestedMaxAge: 14,
  });
  assert.deepEqual(location.geo, {
    "@type": "GeoCoordinates",
    latitude: 25.2048,
    longitude: 55.2708,
  });
  assert.equal("geo" in org, false);
  // An open-ended range carries one bound only.
  const [open] = academyLd({
    name: "Falcons FC",
    logo: null,
    origin: ORIGIN,
    url: `${ORIGIN}/`,
    locale: "en",
    site: site([CONTACT]),
    facts: { sports: [], ages: { min: 6, max: null }, geo: null },
  });
  assert.deepEqual(open.audience, { "@type": "PeopleAudience", suggestedMinAge: 6 });
});

test("the pin stays off when the branch and the contact name different places (A1)", () => {
  const facts = (address) => ({
    sports: [],
    ages: null,
    geo: { lat: 25.2048, lng: 55.2708 },
    geoAddress: address,
  });
  const ld = (f) =>
    academyLd({
      name: "Falcons FC",
      logo: null,
      origin: ORIGIN,
      url: `${ORIGIN}/`,
      locale: "en",
      site: site([CONTACT]),
      facts: f,
    })[1];
  assert.equal("geo" in ld(facts({ en: "Somewhere Else Road 9" })), false);
  // The same address (case and spacing aside), or a branch with none stated: the pin stays.
  assert.equal("geo" in ld(facts({ en: CONTACT.address.en.toUpperCase() + " " })), true);
  assert.equal("geo" in ld(facts(null)), true);
  // A programme that names no age is not counted: the range is the ones that publish one.
  assert.deepEqual(
    academyFacts(programmes({ key: "a", minAge: 6, maxAge: 9 }, { key: "b" })).ages,
    { min: 6, max: 9 },
  );
});

test("without facts nothing is invented; without an address the pin has no home (A1)", () => {
  const [org, location] = academy([CONTACT]);
  for (const key of ["sport", "audience"]) assert.equal(key in org, false, key);
  assert.equal("geo" in location, false);
  const [only, ...rest] = academyLd({
    name: "A",
    logo: null,
    origin: "https://a.example",
    url: "https://a.example/",
    locale: "en",
    site: site([{ kind: "contact", email: "a@a.example" }]),
    facts: academyFacts(LIVE),
  });
  assert.equal(rest.length, 0);
  assert.equal("geo" in only, false);
  assert.deepEqual(only.sport, ["football", "track and field"]);
  // A bad pin is left out, never repaired.
  const [, bad] = academyLd({
    name: "A",
    logo: null,
    origin: ORIGIN,
    url: `${ORIGIN}/`,
    locale: "en",
    site: site([CONTACT]),
    facts: { sports: [], ages: null, geo: { lat: 0, lng: 0 } },
  });
  assert.equal("geo" in bad, false);
});

test("events take the pin and ages the live data carries, matched exactly (A1)", () => {
  const live = {
    sections: [
      ...LIVE.sections,
      {
        sectionId: "t1",
        kind: "trials",
        items: [
          {
            key: "t",
            startsAt: "2026-11-20T17:00",
            endsAt: "2026-11-20T18:30",
            minAge: 8,
            maxAge: 12,
          },
        ],
      },
    ],
  };
  const [trial, session, elsewhere] = eventsWithFacts(
    [
      EVENT,
      { ...EVENT, type: "session", address: { en: "  12 AL WASL road " } },
      { ...EVENT, type: "camp", startsAt: "2026-11-21T09:00", address: { en: "Elsewhere 1" } },
    ],
    live,
  );
  assert.deepEqual(trial.geo, { lat: 25.2048, lng: 55.2708 });
  assert.deepEqual(trial.ages, { min: 8, max: 12 });
  // The address matches however it is cased or spaced; a session never takes a trial's ages.
  assert.deepEqual(session.geo, { lat: 25.2048, lng: 55.2708 });
  assert.equal("ages" in session, false);
  // No branch with that address and no trial at that time: nothing is added.
  assert.equal("geo" in elsewhere, false);
  assert.equal("ages" in elsewhere, false);
  // Two branches at one address: ambiguous, so no pin.
  const twin = {
    sections: [
      {
        kind: "branches",
        items: [
          { key: "a", address: { en: "12 Al Wasl Road" }, location: { lat: 25.2, lng: 55.3 } },
          { key: "b", address: { en: "12 Al Wasl Road" }, location: { lat: 25.1, lng: 55.4 } },
        ],
      },
    ],
  };
  assert.equal("geo" in eventsWithFacts([EVENT], twin)[0], false);
  assert.deepEqual(eventsWithFacts([EVENT], null), [EVENT]);
  const [ld] = events(eventsWithFacts([EVENT], live));
  assert.equal(ld.typicalAgeRange, "8-12");
  assert.equal(ld.location.geo.latitude, 25.2048);
});

test("a SportsEvent's venue carries its pin and the event its ages when the caller has them (A1)", () => {
  const [ld] = events([
    { ...EVENT, geo: { lat: 25.2048, lng: 55.2708 }, ages: { min: 8, max: 12 } },
  ]);
  assert.deepEqual(ld.location.geo, {
    "@type": "GeoCoordinates",
    latitude: 25.2048,
    longitude: 55.2708,
  });
  assert.equal(ld.typicalAgeRange, "8-12");
  const [plain] = events([EVENT]);
  assert.equal("geo" in plain.location, false);
  assert.equal("typicalAgeRange" in plain, false);
  const [outOfRange] = events([{ ...EVENT, geo: { lat: 125, lng: 55 } }]);
  assert.equal("geo" in outOfRange.location, false);
});

test("age ranges are written as schema.org does", () => {
  assert.equal(typicalAgeRange({ min: 5, max: 12 }), "5-12");
  assert.equal(typicalAgeRange({ min: 5 }), "5-");
  assert.equal(typicalAgeRange({ max: 12 }), "-12");
  assert.equal(typicalAgeRange({ min: -1, max: 1.5 }), null);
  assert.equal(typicalAgeRange(null), null);
});

// ---- Courses and trial events from the live programme data (SEO-T16) ----

const BRANCH = {
  key: "brAAAA",
  label: { en: "Al Wasl" },
  place: { en: "Al Wasl Sports Club" },
  address: { en: "12 Al Wasl Road" },
  location: { lat: 25.2048, lng: 55.2708 },
};
const PROVIDER = { name: "Falcons FC", origin: ORIGIN, url: `${ORIGIN}/` };
const PROGRAMME = {
  key: "pgA",
  label: { en: "Junior Football" },
  description: { en: "<p>Skills &amp; games</p>\n  for  <b>beginners</b>." },
  minAge: 6,
  maxAge: 9,
  branch: "brAAAA",
  fee: { amountMinor: 45000, currency: "AED", cadence: "month" },
  slots: [
    { weekday: 2, start: "17:00", end: "18:00" },
    { weekday: 0, start: "17:00", end: "18:00" },
    { weekday: 4, start: "09:30", end: "10:30" },
  ],
};
const courses = (items, extra = {}) =>
  coursesLd({
    open: true,
    programmes: items,
    branches: [BRANCH],
    contact: CONTACT,
    provider: PROVIDER,
    locale: "en",
    fallback: "en",
    ...extra,
  });

test("a Course per live programme: provider, ages, onsite weekly schedule, branch place (T16)", () => {
  const [c, ...rest] = courses([PROGRAMME]);
  assert.equal(rest.length, 0);
  assert.equal(c["@context"], "https://schema.org");
  assert.equal(c["@type"], "Course");
  assert.equal(c.name, "Junior Football");
  assert.equal(c.description, "Skills & games for beginners.");
  assert.deepEqual(c.provider, {
    "@type": "SportsOrganization",
    "@id": `${ORIGIN}/#organization`,
    name: "Falcons FC",
    url: `${ORIGIN}/`,
  });
  assert.equal(c.typicalAgeRange, "6-9");
  assert.deepEqual(c.audience, {
    "@type": "PeopleAudience",
    suggestedMinAge: 6,
    suggestedMaxAge: 9,
  });
  const i = c.hasCourseInstance;
  assert.equal(i["@type"], "CourseInstance");
  assert.equal(i.courseMode, "onsite");
  assert.equal(i.location["@type"], "Place");
  assert.equal(i.location.name, "Al Wasl");
  assert.equal(i.location.address.streetAddress, "12 Al Wasl Road");
  // The contact section names the same street, so the city and country come with it.
  assert.equal(i.location.address.addressLocality, "Dubai");
  assert.equal(i.location.address.addressCountry, "AE");
  assert.equal(i.location.geo.latitude, 25.2048);
  assert.deepEqual(schemaErrors(courses([PROGRAMME])), []);
});

test("the weekly slots become Schedules: days as schema.org DayOfWeek, times as HH:MM (T16)", () => {
  const [c] = courses([PROGRAMME]);
  assert.deepEqual(c.hasCourseInstance.courseSchedule, [
    {
      "@type": "Schedule",
      repeatFrequency: "P1W",
      byDay: ["https://schema.org/Thursday"],
      startTime: "09:30",
      endTime: "10:30",
    },
    {
      "@type": "Schedule",
      repeatFrequency: "P1W",
      byDay: ["https://schema.org/Sunday", "https://schema.org/Tuesday"],
      startTime: "17:00",
      endTime: "18:00",
    },
  ]);
  const [bad] = courses([
    {
      ...PROGRAMME,
      slots: [
        { weekday: 7, start: "17:00", end: "18:00" },
        { weekday: 1, start: "5pm", end: "18:00" },
        { weekday: 6, start: "08:00", end: "09:00" },
      ],
    },
  ]);
  assert.deepEqual(
    bad.hasCourseInstance.courseSchedule.map((s) => s.byDay),
    [["https://schema.org/Saturday"]],
  );
});

test("an open-ended age range stays open; ages without slots still make a Course (T16)", () => {
  const [from] = courses([{ key: "pgB", label: { en: "Adults" }, minAge: 18 }]);
  assert.equal(from.typicalAgeRange, "18-");
  assert.deepEqual(from.audience, { "@type": "PeopleAudience", suggestedMinAge: 18 });
  assert.equal("hasCourseInstance" in from, false);
  assert.equal("description" in from, false);
  const [upTo] = courses([{ key: "pgC", label: { en: "Minis" }, maxAge: 5 }]);
  assert.equal(upTo.typicalAgeRange, "-5");
});

test("a programme with no title, or with neither slots nor ages, is skipped; keys are not repeated (T16)", () => {
  assert.deepEqual(courses([{ key: "x", label: {}, minAge: 5 }]), []);
  assert.deepEqual(courses([{ key: "y", label: { en: "Open play" }, slots: [] }]), []);
  assert.deepEqual(
    courses([
      { key: "y", label: { en: "Bad times" }, slots: [{ weekday: 1, start: "x", end: "y" }] },
    ]),
    [],
  );
  assert.equal(courses([PROGRAMME, PROGRAMME, { ...PROGRAMME, key: "pgZ" }]).length, 2);
});

test("a programme names its place only through a branch the site shows (T16)", () => {
  const [none] = courses([{ ...PROGRAMME, branch: null }]);
  assert.equal("location" in none.hasCourseInstance, false);
  const [unknown] = courses([{ ...PROGRAMME, branch: "brOther" }]);
  assert.equal("location" in unknown.hasCourseInstance, false);
  // A branch with its own different street gets no city from the contact; with no pin, no geo.
  const [other] = courses([PROGRAMME], {
    branches: [{ ...BRANCH, address: { en: "9 Other Street" }, location: null }],
  });
  const place = other.hasCourseInstance.location;
  assert.deepEqual(place.address, { "@type": "PostalAddress", streetAddress: "9 Other Street" });
  assert.equal("geo" in place, false);
  // A branch with no street address is no place.
  const [noStreet] = courses([PROGRAMME], { branches: [{ ...BRANCH, address: null }] });
  assert.equal("location" in noStreet.hasCourseInstance, false);
});

test("Courses carry no price and no person; long descriptions are shortened (T16)", () => {
  const [c] = courses([
    { ...PROGRAMME, description: { en: `${"word ".repeat(120)}<script>alert(1)</script>` } },
  ]);
  const json = JSON.stringify(c);
  assert.equal(/offers|price|fee|coach|person|Person|amountMinor|AED/.test(json), false);
  assert.ok(c.description.length <= 300);
  assert.ok(c.description.endsWith("…"));
  assert.equal(/[<>]/.test(c.description), false);
});

test("a closed site emits no Courses and no trial Events (T16)", () => {
  assert.deepEqual(courses([PROGRAMME], { open: false }), []);
  assert.deepEqual(trials([TRIAL], { open: false }), []);
});

const TRIAL = {
  key: "trA",
  label: { en: "Under-12 trial" },
  description: { en: "Bring boots." },
  place: { en: "Al Wasl Sports Club" },
  address: { en: "12 Al Wasl Road" },
  branch: "brAAAA",
  minAge: 8,
  maxAge: 12,
  startsAt: "2026-11-20T17:00",
  endsAt: "2026-11-20T18:30",
  bookable: true,
};
const trials = (items, extra = {}) =>
  trialEventsLd({
    open: true,
    now: new Date("2026-11-19T10:00:00Z"),
    trials: items,
    branches: [BRANCH],
    contact: CONTACT,
    organizer: PROVIDER,
    pageUrl: `${ORIGIN}/trials`,
    abs,
    locale: "en",
    fallback: "en",
    ...extra,
  });

test("a dated trial session is a SportsEvent with place, pin, ages and the academy as organizer (T16)", () => {
  const [e, ...rest] = trials([TRIAL]);
  assert.equal(rest.length, 0);
  assert.equal(e["@type"], "SportsEvent");
  assert.equal(e.name, "Under-12 trial");
  assert.equal(e.startDate, "2026-11-20T17:00");
  assert.equal(e.endDate, "2026-11-20T18:30");
  assert.equal(e.typicalAgeRange, "8-12");
  assert.equal(e.eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
  assert.equal(e.location.name, "Al Wasl Sports Club");
  assert.equal(e.location.address.addressLocality, "Dubai");
  assert.equal(e.location.geo.latitude, 25.2048);
  assert.equal(e.organizer["@id"], `${ORIGIN}/#organization`);
  assert.equal(e.url, `${ORIGIN}/trials`);
  // Not priced and never claimed free.
  assert.equal("offers" in e, false);
  assert.equal("isAccessibleForFree" in e, false);
  assert.deepEqual(schemaErrors(trials([TRIAL])), []);
});

test("a trial held at another address than its branch gets no pin; markup in its words is dropped; a date that does not exist is no event (T16)", () => {
  const [other] = trials([{ ...TRIAL, address: { en: "5 Another Street" } }]);
  assert.equal(other.location.geo, undefined);
  const [same] = trials([TRIAL]);
  assert.ok(same.location.geo, "a trial at its branch's own address keeps the pin");
  const [marked] = trials([{ ...TRIAL, description: { en: "<b>Come</b> &amp; try" } }]);
  assert.equal(marked.description, "Come & try");
  assert.deepEqual(
    trials([{ ...TRIAL, startsAt: "2026-02-31T10:00", endsAt: "2026-02-31T11:00" }]),
    [],
  );
});

test("trials are not fabricated: no dates, no node; weekly slots never become dates (T16)", () => {
  assert.deepEqual(trials([{ ...TRIAL, startsAt: undefined, endsAt: undefined }]), []);
  assert.deepEqual(
    trials([{ ...TRIAL, startsAt: undefined, endsAt: undefined, slots: PROGRAMME.slots }]),
    [],
  );
  assert.deepEqual(trials([{ ...TRIAL, startsAt: "20 Nov", endsAt: "2026-11-20T18:30" }]), []);
  assert.deepEqual(trials([{ ...TRIAL, endsAt: "2026-11-20T16:00" }]), []);
  // No place or street: nothing.
  assert.deepEqual(trials([{ ...TRIAL, place: null, branch: null }]), []);
  assert.deepEqual(trials([{ ...TRIAL, address: null, branch: null }]), []);
});

test("past trials and sessions the events section already lists are left out (T16)", () => {
  assert.deepEqual(
    trials([{ ...TRIAL, startsAt: "2026-10-01T17:00", endsAt: "2026-10-01T18:00" }]),
    [],
  );
  assert.deepEqual(trials([TRIAL], { listed: [EVENT] }).length, 0);
  assert.equal(
    trials([
      TRIAL,
      TRIAL,
      { ...TRIAL, key: "trB", startsAt: "2026-11-22T17:00", endsAt: "2026-11-22T18:00" },
    ]).length,
    2,
  );
});

test("the v2 theme's FAQ and branch nodes carry every required property", () => {
  const org = { id: "https://falcons.example/#organization" };
  const nodes = [
    ...v2FaqLd([{ question: "What age?", answer: "From 5." }]),
    ...v2PlacesLd(
      [
        { name: "North pitch", address: "1 Park Road", location: { lat: 25.2, lng: 55.27 } },
        { name: "South pitch", address: "2 Park Road", location: null },
      ],
      org,
    ),
  ];
  assert.equal(nodes.length, 3);
  assert.equal(nodes[1].geo["@type"], "GeoCoordinates");
  assert.equal("geo" in nodes[2], false);
  assert.deepEqual(schemaErrors(nodes), []);
});

/**
 * Every `@type` a source file of the academy site writes (lib, app) is a type the table above
 * validates (SEO-T01): a new node type cannot reach a site before its required properties are
 * listed. A `"@type": x ?? "Fallback"` counts its literal fallback. Tests are skipped.
 */
function emittedTypes(roots, base) {
  const found = new Map();
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(new URL(`${dir}/`, base), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const path = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(path);
      } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name)) {
        const src = readFileSync(new URL(path, base), "utf8");
        for (const m of src.matchAll(/"@type":[^,\n{}]*?"([A-Z][A-Za-z]+)"/g))
          found.set(m[1], path);
      }
    }
  };
  for (const r of roots) walk(r);
  return found;
}

test("every JSON-LD @type the academy site emits has its required properties validated", () => {
  const found = emittedTypes(
    ["../../src/functions", "../../src/constants", "../../src/types", "../../src/app"],
    import.meta.url,
  );
  for (const t of ["SportsOrganization", "Course", "SportsEvent", "GeoCoordinates", "FAQPage"])
    assert.ok(found.has(t), `the scan sees ${t}`);
  const missing = [...found].filter(([t]) => !(t in REQUIRED)).map(([t, f]) => `${t} (${f})`);
  assert.deepEqual(missing, [], "add each type to REQUIRED with its required properties");
});

test("the type scan reads a typed fallback and skips nothing it should see", () => {
  const src = '{ "@type": o.kind ?? "WebPage", x: { "@type": "Place" } }';
  const types = [...src.matchAll(/"@type":[^,\n{}]*?"([A-Z][A-Za-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(types, ["WebPage", "Place"]);
});

// --- ACA-2482: the WebSite node and its SearchAction ------------------------------------------------

const site2482 = (locale = "en", searchUrl = `${ORIGIN}/search`) =>
  websiteLd({ name: "Falcons", origin: ORIGIN, url: `${ORIGIN}/`, searchUrl, locale });

test("the home page's WebSite names the site's search page as its SearchAction target (ACA-2482)", () => {
  const [node] = site2482();
  assert.equal(node["@context"], "https://schema.org");
  assert.equal(node["@type"], "WebSite");
  assert.equal(node["@id"], websiteId(ORIGIN));
  assert.equal(node["@id"], `${ORIGIN}/#website`);
  assert.equal(node.url, `${ORIGIN}/`);
  assert.equal(node.inLanguage, "en");
  assert.deepEqual(node.publisher, { "@id": `${ORIGIN}/#organization` });
  const action = node.potentialAction;
  assert.equal(action["@type"], "SearchAction");
  assert.equal(action.target["@type"], "EntryPoint");
  assert.equal(action.target.urlTemplate, `${ORIGIN}/search?q={search_term_string}`);
  assert.equal(action["query-input"], "required name=search_term_string");
  assert.equal(SEARCH_PARAM, "q");
  assert.deepEqual(schemaErrors(site2482()), []);
});

test("the SearchAction follows the visited language's search page (ACA-2482)", () => {
  const [ar] = site2482("ar", `${ORIGIN}/ar/search`);
  assert.equal(ar.inLanguage, "ar");
  assert.equal(ar.potentialAction.target.urlTemplate, `${ORIGIN}/ar/search?q={search_term_string}`);
  // One site node in every language: the same @id.
  assert.equal(ar["@id"], site2482()[0]["@id"]);
});

test("no WebSite node without https URLs or a name (ACA-2482)", () => {
  assert.deepEqual(site2482("en", "http://falcons.example/search"), []);
  assert.deepEqual(
    websiteLd({
      name: " ",
      origin: ORIGIN,
      url: `${ORIGIN}/`,
      searchUrl: `${ORIGIN}/search`,
      locale: "en",
    }),
    [],
  );
  assert.deepEqual(
    websiteLd({
      name: "Falcons",
      origin: ORIGIN,
      url: "javascript:alert(1)",
      searchUrl: `${ORIGIN}/search`,
      locale: "en",
    }),
    [],
  );
});

test("the route emits the WebSite on a redesigned site's home page only, and the search page reads ?q= (ACA-2482)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const route = readFileSync(
    join(here, "..", "..", "src", "app", "[locale]", "[[...path]]", "page.tsx"),
    "utf8",
  );
  // Only on the home page, only while the generated search page answers /search.
  assert.match(route, /page\.path === "\/" && searchable\s*\?\s*websiteLd\(/);
  assert.match(
    route,
    /const searchable = !!found\.v2 && !found\.v2\.pages\.some\(\(p\) => p\.path === SEARCH_PATH\);/,
  );
  assert.match(route, /searchUrl: abs\(SEARCH_PATH\)/);
  const page = readFileSync(
    join(here, "..", "..", "src", "components", "site", "generated", "search.tsx"),
    "utf8",
  );
  assert.match(page, /export const SEARCH_PATH = "\/search";/);
  assert.match(page, /name=\{SEARCH_PARAM\}/);
  assert.match(page, /method="get"/);
  // The generated page is listed, so /search exists on every redesigned site.
  const index = readFileSync(
    join(here, "..", "..", "src", "components", "site", "generated", "index.tsx"),
    "utf8",
  );
  assert.match(index, /searchPage,\n\];/);
});
