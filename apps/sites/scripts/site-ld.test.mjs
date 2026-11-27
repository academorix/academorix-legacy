/** Row 11.4: the academy site's JSON-LD (organization, location, breadcrumbs, events); SEO-T16: programmes, trials. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  academyLd,
  breadcrumbLd,
  eventsLd,
  ldJson,
  ldPrice,
  pageTrail,
  programmesLd,
  trialsLd,
  zonedDateTime,
} from "../lib/ld.ts";
import { faqLd as v2FaqLd, placesLd as v2PlacesLd } from "../lib/v2-view.ts";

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
  Course: ["name", "description", "provider"],
  CourseInstance: ["courseMode", "courseSchedule"],
  Schedule: ["repeatFrequency", "byDay", "startTime", "endTime", "duration"],
  PeopleAudience: [],
  UnitPriceSpecification: ["price", "priceCurrency"],
  // The v2 theme's own nodes (lib/v2-view.ts): the FAQ block and a pin per branch.
  FAQPage: ["mainEntity"],
  Question: ["name", "acceptedAnswer"],
  Answer: ["text"],
  GeoCoordinates: ["latitude", "longitude"],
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

// --- SEO-T16: programmes as Course, trials as SportsEvent, from the public live payload --------

const PROGRAMME = {
  key: "k1",
  label: { en: "Minis", ar: "الصغار" },
  description: { en: "Ball mastery for beginners" },
  place: null,
  address: null,
  minAge: 5,
  maxAge: 7,
  slots: [
    { weekday: 0, start: "17:00", end: "18:30" },
    { weekday: 2, start: "17:00", end: "18:30" },
    { weekday: 5, start: "09:00", end: "10:00" },
    { weekday: 9, start: "09:00", end: "10:00" },
    { weekday: 3, start: "18:00", end: "17:00" },
  ],
  fee: { amountMinor: 45000, currency: "AED", cadence: "monthly" },
  availability: "few",
};

const programmes = (items, extra = {}) =>
  programmesLd({
    items,
    timeZone: "Asia/Dubai",
    provider: { name: "Falcons FC", origin: ORIGIN, url: `${ORIGIN}/` },
    pageUrl: `${ORIGIN}/programmes`,
    register: "/register",
    abs,
    locale: "ar",
    fallback: "en",
    ...extra,
  });

const TRIAL = {
  key: "k2",
  label: { en: "Under-12 trial day" },
  description: { en: "Bring boots and water." },
  place: { en: "Al Wasl Sports Club, 12 Al Wasl Road" },
  address: null,
  startsAt: "2026-12-05T17:00",
  endsAt: "2026-12-05T18:30",
  bookable: true,
};

const NOW = new Date("2026-11-26T08:00:00Z");

const trials = (items, extra = {}) =>
  trialsLd({
    items,
    timeZone: "Asia/Dubai",
    organizer: { name: "Falcons FC", origin: ORIGIN, url: `${ORIGIN}/` },
    pageUrl: `${ORIGIN}/trials`,
    booking: "/book",
    abs,
    locale: "en",
    fallback: "en",
    now: NOW,
    ...extra,
  });

test("a programme is a Course with its ages, weekly sessions and fee", () => {
  const [course] = programmes([PROGRAMME]);
  assert.equal(course["@type"], "Course");
  assert.equal(course.name, "الصغار");
  assert.equal(course.description, "Ball mastery for beginners");
  assert.equal(course.provider["@id"], `${ORIGIN}/#organization`);
  assert.deepEqual(course.audience, {
    "@type": "PeopleAudience",
    suggestedMinAge: 5,
    suggestedMaxAge: 7,
  });
  // One instance per session time; bad weekdays and backwards times are dropped.
  assert.deepEqual(
    course.hasCourseInstance.map((i) => [
      i.courseSchedule.byDay,
      i.courseSchedule.startTime,
      i.courseSchedule.duration,
    ]),
    [
      [["https://schema.org/Friday"], "09:00", "PT1H"],
      [["https://schema.org/Sunday", "https://schema.org/Tuesday"], "17:00", "PT1H30M"],
    ],
  );
  for (const i of course.hasCourseInstance) {
    assert.equal(i.courseMode, "Onsite");
    assert.equal(i.courseSchedule.repeatFrequency, "P1W");
    assert.equal(i.courseSchedule.scheduleTimezone, "Asia/Dubai");
  }
  assert.deepEqual(course.offers, {
    "@type": "Offer",
    category: "Paid",
    url: `${ORIGIN}/register`,
    price: "450",
    priceCurrency: "AED",
    availability: "https://schema.org/LimitedAvailability",
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: "450",
      priceCurrency: "AED",
      billingDuration: "P1M",
    },
  });
});

test("a programme says only what the payload holds", () => {
  const [bare] = programmes(
    [{ ...PROGRAMME, minAge: null, maxAge: null, slots: [], fee: null, availability: null }],
    { register: null },
  );
  for (const key of ["audience", "hasCourseInstance", "offers"]) assert.equal(key in bare, false);
  const [termly] = programmes([
    {
      ...PROGRAMME,
      availability: null,
      fee: { amountMinor: 0, currency: "AED", cadence: "termly" },
    },
  ]);
  assert.equal(termly.offers.category, "Free");
  assert.equal("priceSpecification" in termly.offers, false);
  assert.equal("availability" in termly.offers, false);
  const [unsafe] = programmes([PROGRAMME], { register: "javascript:alert(1)" });
  assert.equal(unsafe.offers.url, `${ORIGIN}/programmes`);
  // No description: thin, no node.
  assert.deepEqual(programmes([{ ...PROGRAMME, description: null }]), []);
  assert.deepEqual(programmes([{ ...PROGRAMME, label: {} }]), []);
});

test("a trial is a SportsEvent with the zone's offset, booked while it can be", () => {
  const [ev] = trials([TRIAL]);
  assert.equal(ev["@type"], "SportsEvent");
  assert.equal(ev.startDate, "2026-12-05T17:00:00+04:00");
  assert.equal(ev.endDate, "2026-12-05T18:30:00+04:00");
  assert.equal(ev.location.name, "Al Wasl Sports Club, 12 Al Wasl Road");
  assert.equal(ev.url, `${ORIGIN}/book`);
  assert.equal("offers" in ev, false);
  const [closed] = trials([{ ...TRIAL, bookable: false }]);
  assert.equal(closed.url, `${ORIGIN}/trials`);
  const [external] = trials([TRIAL], { booking: "https://book.example/t" });
  assert.equal(external.url, "https://book.example/t");
});

test("trial times follow daylight saving in the academy's zone", () => {
  const [winter] = trials(
    [{ ...TRIAL, startsAt: "2026-12-05T10:00", endsAt: "2026-12-05T11:00" }],
    {
      timeZone: "Europe/London",
    },
  );
  assert.equal(winter.startDate, "2026-12-05T10:00:00+00:00");
  const [summer] = trials(
    [{ ...TRIAL, startsAt: "2027-07-03T10:00", endsAt: "2027-07-03T11:00" }],
    {
      timeZone: "Europe/London",
    },
  );
  assert.equal(summer.startDate, "2027-07-03T10:00:00+01:00");
  assert.equal(zonedDateTime("2026-12-05T17:00", "Not/AZone"), null);
  assert.equal(zonedDateTime("5 Dec", "Asia/Dubai"), null);
});

test("a past, unplaced or unnamed trial emits nothing", () => {
  assert.deepEqual(
    trials([{ ...TRIAL, startsAt: "2026-11-20T17:00", endsAt: "2026-11-20T18:00" }]),
    [],
  );
  assert.deepEqual(trials([{ ...TRIAL, place: null }]), []);
  assert.deepEqual(trials([{ ...TRIAL, label: {} }]), []);
  assert.deepEqual(trials([{ ...TRIAL, endsAt: TRIAL.startsAt }]), []);
  assert.deepEqual(trials([TRIAL], { timeZone: "Not/AZone" }), []);
});

test("programme and trial nodes carry every required property", () => {
  const nodes = [...programmes([PROGRAMME]), ...trials([TRIAL])];
  assert.equal(nodes.length, 2);
  assert.deepEqual(schemaErrors(nodes), []);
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
  const found = emittedTypes(["../lib", "../app"], import.meta.url);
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
