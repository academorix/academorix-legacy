/*
 * Pins the Contact page's night-flight map (ACA-2941, board ContactMap B): the geometry and the
 * clock in components/land/sections/company/flight-geo.ts, and the section's words in the
 * snapshot (the local-options sentence exactly, the worldwide line, no country drawn as where
 * academies are, the map marking only our office in Dubai and academy data in Helsinki, Finland, for
 * now: legal v1.0.5, the owner-signed interim EU hosting of 3 Dec 2026, ACA-3137).
 *
 * Run: `pnpm --filter @academorix/web test` (or `node scripts/run-node-tests.mjs` on this file).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const G = await import(
  new URL("../../src/components/land/sections/company/flight-geo.ts", import.meta.url).href
);
const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const LOCAL_OPTIONS =
  "Local options for the UAE and Saudi Arabia: billed in AED or SAR; VAT added where the law requires it.";

const near = (a, b, tol, what) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

describe("the route's start comes from the device's time zone", () => {
  it("names a known zone's region and places it on the map", () => {
    const o = G.originOf("Europe/London");
    assert.equal(o.region, "GB");
    // the board's London sits at (613, 189.5); the fit puts it within a few units
    near(o.at.x, 613, 10, "London x");
    near(o.at.y, 189.5, 10, "London y");
    assert.equal(G.originOf("Asia/Riyadh").region, "SA");
  });

  it("has no route for a Gulf zone, an unknown zone or none", () => {
    for (const z of ["Asia/Dubai", "Asia/Muscat", "Mars/Olympus", "", null, undefined])
      assert.equal(G.originOf(z), null, String(z));
    // never an inherited property of the table
    for (const z of ["constructor", "__proto__", "toString"]) assert.equal(G.originOf(z), null, z);
  });

  it("measures the distance to Dubai like the board (London 5,470 km, Riyadh 870 km)", () => {
    const l = G.originOf("Europe/London");
    const r = G.originOf("Asia/Riyadh");
    assert.equal(G.distanceToDubaiKm(l.lat, l.lon), 5470);
    assert.equal(G.distanceToDubaiKm(r.lat, r.lon), 870);
  });

  it("places Dubai and Doha where the projection puts them, give or take the board's hand", () => {
    const d = G.project(...G.DUBAI_LAT_LON);
    near(d.x, G.DUBAI.x, 8, "Dubai x");
    near(d.y, G.DUBAI.y, 8, "Dubai y");
  });
});

describe("the route and its view", () => {
  it("bows north and ends at Dubai", () => {
    const o = G.originOf("Europe/London").at;
    const c = G.controlPoint(o, G.DUBAI);
    assert.ok(c.y < (o.y + G.DUBAI.y) / 2, "the curve bows up the map");
    const end = G.quadAt(o, c, G.DUBAI, 1);
    near(end.x, G.DUBAI.x, 1e-9, "end x");
    near(end.y, G.DUBAI.y, 1e-9, "end y");
    const [flown, ahead] = G.quadSplit(o, c, G.DUBAI, G.REST_T);
    assert.match(flown, /^M[\d.]+ [\d.]+Q/);
    assert.ok(ahead.endsWith(`${G.DUBAI.x} ${G.DUBAI.y}`), ahead);
    // a north-south route bows too, never down
    const n = G.originOf("Africa/Nairobi").at;
    assert.ok(G.controlPoint(n, G.DUBAI).y <= (n.y + G.DUBAI.y) / 2);
  });

  it("frames London to Dubai like the board's desktop and phone frames", () => {
    const o = G.originOf("Europe/London").at;
    const d = G.routeView(o, "desktop");
    near(d.vw, 420, 63, "desktop width"); // the board: x0 532, vw 420
    near(d.x0 + d.vw / 2, 742, 20, "desktop centre");
    const p = G.routeView(o, "phone");
    near(p.vw, 376.3, 57, "phone width"); // the board: vw 376.3
  });

  it("keeps both ends of every route clear of the box's edges, on a desktop and a phone", () => {
    for (const zone of Object.keys(G.ORIGINS)) {
      const o = G.originOf(zone).at;
      for (const kind of ["desktop", "phone"]) {
        const v = G.routeView(o, kind);
        assert.ok(G.clearOfEdges(v, o, kind), `${zone} ${kind}: start at the edge`);
        assert.ok(G.clearOfEdges(v, G.DUBAI, kind), `${zone} ${kind}: Dubai at the edge`);
        assert.ok(
          Math.abs(v.vw / v.vh - G.BOX[kind].w / G.BOX[kind].h) < 1e-9,
          `${zone} ${kind}: view keeps the box's shape`,
        );
      }
    }
  });

  it("puts academy data at Helsinki, Finland (legal v1.0.5), and no mark at Doha", () => {
    assert.deepEqual(G.MILAN, G.project(45.4642, 9.19));
    assert.equal(G.DOHA, undefined, "no Doha point is left to draw");
    assert.equal(G.showDoha, undefined);
  });

  it("frames Milan and Dubai with no route, both clear, the academy-data mark shown", () => {
    for (const kind of ["desktop", "phone"]) {
      const v = G.homeView(kind);
      assert.ok(G.clearOfEdges(v, G.DUBAI, kind));
      assert.ok(G.clearOfEdges(v, G.MILAN, kind));
      assert.equal(G.showDataPlace(null, kind, v), true, `${kind}: Milan shown`);
    }
  });

  it("draws the academy-data mark only where it stays clear (London desktop yes; phone route, Zurich, Riyadh, Tokyo no)", () => {
    const at = (zone) => G.originOf(zone).at;
    const shown = (zone, kind) => G.showDataPlace(at(zone), kind, G.routeView(at(zone), kind));
    assert.equal(shown("Europe/London", "desktop"), true);
    assert.equal(shown("Europe/London", "phone"), false);
    // Zurich sits beside Milan: the mark would meet the route's start
    assert.equal(shown("Europe/Zurich", "desktop"), false);
    assert.equal(shown("Asia/Riyadh", "desktop"), false);
    assert.equal(shown("Asia/Tokyo", "desktop"), false);
  });

  it("places a point in percent of the box", () => {
    const v = { x0: 100, y0: 50, vw: 200, vh: 100 };
    assert.deepEqual(G.percentOf(v, { x: 150, y: 75 }), { left: "25%", top: "25%" });
  });
});

describe("the first-view flight", () => {
  const linear = (x) => x;
  it("draws the route, then flies the plane to its resting place, and rests", () => {
    assert.deepEqual(G.flightFrame(0, linear), { drawn: 0, t: 0 });
    assert.deepEqual(G.flightFrame(G.DRAW_MS / 2, linear), { drawn: 0.5, t: 0 });
    assert.deepEqual(G.flightFrame(G.DRAW_MS, linear), { drawn: 1, t: 0 });
    near(G.flightFrame(G.DRAW_MS + G.FLY_MS / 2, linear).t, G.REST_T / 2, 1e-9, "half way");
    assert.deepEqual(G.flightFrame(G.DRAW_MS + G.FLY_MS, linear), { drawn: 1, t: G.REST_T });
    assert.deepEqual(G.flightFrame(99_999, linear), { drawn: 1, t: G.REST_T });
  });
  it("never moves backwards", () => {
    let last = -1;
    for (let ms = 0; ms <= G.DRAW_MS + G.FLY_MS; ms += 50) {
      const f = G.flightFrame(ms, (x) => 1 - (1 - x) ** 3);
      const v = f.drawn + f.t;
      assert.ok(v >= last, `at ${ms} ms`);
      last = v;
    }
  });
});

describe("the clock", () => {
  it("reads Dubai time and weekday, Monday first, in Latin digits", () => {
    assert.deepEqual(G.dubaiClock(new Date("2026-12-01T10:32:00Z")), { hhmm: "14:32", day: 1 });
    // Saturday 11:05 in Dubai: the weekend (day 5)
    assert.deepEqual(G.dubaiClock(new Date("2026-12-05T07:05:00Z")), { hhmm: "11:05", day: 5 });
    // across midnight in Dubai
    assert.deepEqual(G.dubaiClock(new Date("2026-12-06T21:00:00Z")), { hhmm: "01:00", day: 0 });
  });
  it("says how far Dubai is ahead of the device", () => {
    const at = (offset) => ({ getTimezoneOffset: () => offset });
    assert.equal(G.dubaiAheadMinutes(at(0)), 240); // London in winter
    assert.equal(G.dubaiAheadMinutes(at(-180)), 60); // Riyadh
    assert.equal(G.dubaiAheadMinutes(at(-240)), 0); // Dubai
    assert.equal(G.dubaiAheadMinutes(at(-330)), -90); // India
    assert.equal(G.signedHours(240), "+4");
    assert.equal(G.signedHours(60), "+1");
    assert.equal(G.signedHours(-90), "-1.5");
    assert.equal(G.signedHours(0), "0");
  });
  it("ticks on the minute", () => {
    assert.equal(G.msToNextMinute(new Date("2026-12-01T10:32:30.500Z")), 29_500);
    assert.equal(G.msToNextMinute(new Date("2026-12-01T10:32:00.000Z")), 60_000);
  });
  it("fills the instruments' templates, the number apart from its unit", () => {
    assert.deepEqual(G.fillN("{n} km", "5,470"), { text: "5,470 km", before: "", after: "km" });
    assert.deepEqual(G.fillN("{n} س", "+1"), { text: "+1 س", before: "", after: "س" });
    assert.equal(
      G.fillAll("from {origin}, {distance} km, {x}", { origin: "A", distance: "9" }),
      "from A, 9 km, {x}",
    );
  });
});

describe("the section's words (landing truth)", () => {
  const contact = Object.values(LOCAL_DOCS)
    .flat()
    .find((d) => d.path === "/contact");
  const facts = contact.sections.find((s) => s._type === "companyFacts");

  it("is the flight layout with the worldwide line", () => {
    assert.equal(facts.layout, "flight");
    assert.equal(facts.title, "From the Emirates to academies everywhere");
    assert.ok(facts.title.includes(facts.titleMark));
  });

  it("says the local-options sentence exactly, under Where we work", () => {
    const work = facts.items.find((i) => i.title === "Where we work");
    assert.equal(work.note, LOCAL_OPTIONS);
    assert.ok(!work.flags?.length, "no country flag drawn as where academies are");
    assert.doesNotMatch(JSON.stringify(contact), /\b(?:VAT|tax) invoices?\b/i);
  });

  it("marks only our office (Dubai) and academy data (Helsinki, Finland), and works Monday to Friday", () => {
    const f = facts.flight;
    assert.equal(f.dubai, "Dubai");
    // the academy-data mark's label (the field keeps its old name `doha` for stored content)
    assert.equal(f.doha, "Helsinki, Finland");
    assert.equal(f.stored, "Academy data stored");
    assert.equal(
      f.mapHome,
      "Map from Helsinki, Finland, where academy data is stored, to our office in Dubai.",
    );
    assert.doesNotMatch(JSON.stringify(f), /\b(?:Doha|Qatar)\b|\bof the Gulf\b/);
    assert.deepEqual(
      f.week.days.map((d) => Boolean(d.on)),
      [true, true, true, true, true, false, false],
    );
    for (const k of ["mapRoute"]) assert.match(f[k], /\{origin\}.*\{distance\}/);
    assert.match(f.hours, /\{n\}/);
    assert.match(f.km, /\{n\}/);
  });

  it("has Arabic and Russian words for every new string, the title mark inside the title", () => {
    const words = [
      facts.title,
      facts.items[0].body,
      LOCAL_OPTIONS,
      ...Object.entries(facts.flight)
        .filter(([k, v]) => typeof v === "string" && k !== "zone")
        .map(([, v]) => v),
    ];
    for (const [lang, dict] of [
      ["ar", AR],
      ["ru", RU],
    ]) {
      for (const w of words) assert.ok(dict.strings[w], `${lang}: no entry for "${w}"`);
      assert.ok(dict.strings[facts.title].includes(dict.marks[facts.title]), `${lang}: mark`);
    }
    // Arabic names both currencies (development's lt5 wording, ACA-2946: the dirham and the riyal
    // spelled out, or their Latin codes) and adds VAT only where the law requires it
    assert.match(AR.strings[LOCAL_OPTIONS], /AED|الدرهم/);
    assert.match(AR.strings[LOCAL_OPTIONS], /SAR|الريال/);
  });

  it("labels the academy-data mark Helsinki, Finland in Arabic and Russian, never Doha or Qatar", () => {
    const f = facts.flight;
    assert.equal(AR.strings[f.doha], "هلسنكي، فنلندا");
    assert.equal(RU.strings[f.doha], "Милан (Италия)");
    for (const [lang, dict, place, gulf] of [
      ["ar", AR, /ميلانو/, /قطر|الدوحة/],
      ["ru", RU, /Милан/, /Катар|Дох/],
    ]) {
      for (const k of ["doha", "mapHome"]) {
        assert.match(dict.strings[f[k]], place, `${lang} ${k}`);
        assert.doesNotMatch(dict.strings[f[k]], gulf, `${lang} ${k}`);
      }
      assert.equal(dict.strings.Doha, undefined, `${lang}: no Doha label left`);
    }
  });
});
