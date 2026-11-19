/** Row 11.4: the academy site's JSON-LD (organization, location, breadcrumbs, events). */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  academyFacts,
  academyLd,
  breadcrumbLd,
  eventsLd,
  eventsWithFacts,
  ldJson,
  ldPrice,
  pageTrail,
  typicalAgeRange,
} from "../lib/ld.ts";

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
 * apps/web/scripts/json-ld.test.mjs. A node that lacks one, or a type nobody listed here, fails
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
  Offer: ["url", "price", "priceCurrency"],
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
