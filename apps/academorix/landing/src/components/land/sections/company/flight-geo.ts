/**
 * The geometry and the clock of the Contact page's "Where we are" night-flight map (ACA-2941, board
 * ContactMap B on academorix-site-canvas: LandContactMapBDark, BLight, BPhone, BStill). Plain data
 * and pure functions, shared by the server section (`flight.tsx`) and its client island
 * (`flight-client.tsx`), and pinned by `scripts/contact-flight.test.mjs`.
 *
 * - The map is the Trust kit's outline (`../trust/world.ts`, an equirectangular world in a
 *   1200 × 643 space, cropped). `project` places a latitude and longitude in that space (a
 *   least-squares fit to the board's places); our office (Dubai) keeps the board's own point, and
 *   where academy data is stored (Helsinki, Finland, for now: legal v1.0.5, the owner-signed interim EU
 *   hosting of 3 Dec 2026, ACA-3137) is its latitude and longitude through `project`. Geography
 *   never mirrors in right-to-left layouts.
 * - The route starts from the device's time zone (`originOf`: an IANA zone → a place table). Nothing
 *   is asked and nothing is sent: the zone is read in the browser and stays there. A zone the table
 *   does not know, and a Gulf zone (GMT+4: Dubai, Muscat), have no route: the plane sits at Dubai.
 * - The view frames the route (`routeView`); with no route it frames Milan, where academy data is
 *   stored, and our office in Dubai (`homeView`).
 * - Dubai's clock is computed from the device clock (UTC+4 all year, no daylight saving), in Latin
 *   digits, minutes only; the working days come from the content's week (Monday first).
 */

/** A point in the map's own space (the 1200 × 643 of `world.ts`). */
export interface MapPoint {
  x: number;
  y: number;
}

/** Our office: Dubai, United Arab Emirates (the board's point). */
export const DUBAI: MapPoint = { x: 872.5, y: 344.2 };
/**
 * Where academy data is stored: Helsinki, Finland, for now (DATA_LOCATION, legal v1.0.5, ACA-3137):
 * `project(45.4642, 9.19)`, written out (the test pins it against `project`).
 */
export const MILAN: MapPoint = { x: 650.3, y: 218.5 };

/**
 * Where academy data is stored since ACA-4070 (owner-signed, 9 Dec 2026): Helsinki, Finland, for now.
 * `project(60.1699, 24.9384)`, written out.
 */
export const HELSINKI: MapPoint = { x: 727.6, y: 129.4 };
/** Dubai's latitude and longitude, for distances. */
export const DUBAI_LAT_LON = [25.2048, 55.2708] as const;
/** Dubai's offset from UTC in minutes: Gulf Standard Time, GMT+4, no daylight saving. */
export const DUBAI_OFFSET_MIN = 240;
/** The share of the route the plane has flown when it rests (the board's 62 %). */
export const REST_T = 0.62;

/** A latitude and longitude in the map's space: the board's places fitted with least squares. */
export function project(lat: number, lon: number): MapPoint {
  return { x: round1(605.22 + 4.9058 * lon), y: round1(494.01 - 6.0593 * lat) };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Where a time zone's route starts: the place, its region (for its name) and its coordinates. */
export interface Origin {
  /** The IANA time zone the device reported. */
  zone: string;
  /** ISO 3166 region, named in the page's language by `Intl.DisplayNames`. */
  region: string;
  lat: number;
  lon: number;
  /** Where it sits on the map. */
  at: MapPoint;
}

type Place = readonly [region: string, lat: number, lon: number];

/**
 * Time zone → place. A zone that is not here has no route (the plane sits at Dubai). The place is
 * the zone's main city; the label names its region, so no city name needs a translation.
 */
export const ORIGINS: Readonly<Record<string, Place>> = {
  // Europe
  "Europe/London": ["GB", 51.507, -0.128],
  "Europe/Dublin": ["IE", 53.35, -6.26],
  "Europe/Lisbon": ["PT", 38.72, -9.14],
  "Europe/Madrid": ["ES", 40.42, -3.7],
  "Europe/Paris": ["FR", 48.857, 2.352],
  "Europe/Brussels": ["BE", 50.85, 4.35],
  "Europe/Amsterdam": ["NL", 52.37, 4.9],
  "Europe/Luxembourg": ["LU", 49.61, 6.13],
  "Europe/Berlin": ["DE", 52.52, 13.405],
  "Europe/Zurich": ["CH", 47.37, 8.54],
  "Europe/Rome": ["IT", 41.9, 12.5],
  "Europe/Vienna": ["AT", 48.21, 16.37],
  "Europe/Prague": ["CZ", 50.08, 14.44],
  "Europe/Warsaw": ["PL", 52.23, 21.01],
  "Europe/Budapest": ["HU", 47.5, 19.04],
  "Europe/Stockholm": ["SE", 59.33, 18.07],
  "Europe/Oslo": ["NO", 59.91, 10.75],
  "Europe/Copenhagen": ["DK", 55.68, 12.57],
  "Europe/Helsinki": ["FI", 60.17, 24.94],
  "Europe/Athens": ["GR", 37.98, 23.73],
  "Europe/Bucharest": ["RO", 44.43, 26.1],
  "Europe/Sofia": ["BG", 42.7, 23.32],
  "Europe/Belgrade": ["RS", 44.79, 20.45],
  "Europe/Istanbul": ["TR", 41.01, 28.98],
  "Europe/Kyiv": ["UA", 50.45, 30.52],
  "Europe/Kiev": ["UA", 50.45, 30.52],
  "Europe/Minsk": ["BY", 53.9, 27.57],
  "Europe/Moscow": ["RU", 55.76, 37.62],
  // Africa
  "Africa/Cairo": ["EG", 30.04, 31.24],
  "Africa/Casablanca": ["MA", 33.57, -7.59],
  "Africa/Algiers": ["DZ", 36.75, 3.06],
  "Africa/Tunis": ["TN", 36.81, 10.18],
  "Africa/Tripoli": ["LY", 32.89, 13.19],
  "Africa/Khartoum": ["SD", 15.5, 32.56],
  "Africa/Addis_Ababa": ["ET", 9.03, 38.74],
  "Africa/Nairobi": ["KE", -1.29, 36.82],
  "Africa/Dar_es_Salaam": ["TZ", -6.79, 39.21],
  "Africa/Lagos": ["NG", 6.52, 3.38],
  "Africa/Accra": ["GH", 5.6, -0.19],
  "Africa/Johannesburg": ["ZA", -26.2, 28.05],
  // Western and South Asia
  "Asia/Riyadh": ["SA", 24.71, 46.68],
  "Asia/Kuwait": ["KW", 29.38, 47.98],
  "Asia/Bahrain": ["BH", 26.23, 50.59],
  "Asia/Qatar": ["QA", 25.29, 51.53],
  "Asia/Aden": ["YE", 12.79, 45.02],
  "Asia/Baghdad": ["IQ", 33.32, 44.37],
  "Asia/Tehran": ["IR", 35.69, 51.39],
  "Asia/Beirut": ["LB", 33.89, 35.5],
  "Asia/Amman": ["JO", 31.95, 35.93],
  "Asia/Damascus": ["SY", 33.51, 36.29],
  "Asia/Baku": ["AZ", 40.41, 49.87],
  "Asia/Tbilisi": ["GE", 41.72, 44.79],
  "Asia/Yerevan": ["AM", 40.18, 44.51],
  "Asia/Kabul": ["AF", 34.56, 69.21],
  "Asia/Karachi": ["PK", 24.86, 67.0],
  "Asia/Kolkata": ["IN", 28.61, 77.21],
  "Asia/Calcutta": ["IN", 28.61, 77.21],
  "Asia/Kathmandu": ["NP", 27.72, 85.32],
  "Asia/Colombo": ["LK", 6.93, 79.86],
  "Asia/Dhaka": ["BD", 23.81, 90.41],
  "Asia/Tashkent": ["UZ", 41.3, 69.24],
  "Asia/Almaty": ["KZ", 43.24, 76.89],
  // East and South-East Asia, Oceania
  "Asia/Bangkok": ["TH", 13.76, 100.5],
  "Asia/Ho_Chi_Minh": ["VN", 10.82, 106.63],
  "Asia/Saigon": ["VN", 10.82, 106.63],
  "Asia/Jakarta": ["ID", -6.21, 106.85],
  "Asia/Singapore": ["SG", 1.35, 103.82],
  "Asia/Kuala_Lumpur": ["MY", 3.14, 101.69],
  "Asia/Manila": ["PH", 14.6, 120.98],
  "Asia/Shanghai": ["CN", 31.23, 121.47],
  "Asia/Hong_Kong": ["HK", 22.32, 114.17],
  "Asia/Seoul": ["KR", 37.57, 126.98],
  "Asia/Tokyo": ["JP", 35.68, 139.69],
  "Australia/Perth": ["AU", -31.95, 115.86],
  "Australia/Brisbane": ["AU", -27.47, 153.03],
  "Australia/Sydney": ["AU", -33.87, 151.21],
  "Australia/Melbourne": ["AU", -37.81, 144.96],
  "Pacific/Auckland": ["NZ", -36.85, 174.76],
  // The Americas
  "America/New_York": ["US", 40.71, -74.01],
  "America/Toronto": ["CA", 43.65, -79.38],
  "America/Chicago": ["US", 41.88, -87.63],
  "America/Denver": ["US", 39.74, -104.99],
  "America/Los_Angeles": ["US", 34.05, -118.24],
  "America/Vancouver": ["CA", 49.28, -123.12],
  "America/Mexico_City": ["MX", 19.43, -99.13],
  "America/Bogota": ["CO", 4.71, -74.07],
  "America/Lima": ["PE", -12.05, -77.04],
  "America/Sao_Paulo": ["BR", -23.55, -46.63],
  "America/Argentina/Buenos_Aires": ["AR", -34.6, -58.38],
  "America/Buenos_Aires": ["AR", -34.6, -58.38],
  "America/Santiago": ["CL", -33.45, -70.67],
};

/** Gulf time zones (GMT+4, like Dubai): no route, the plane sits at Dubai. */
export const GULF_ZONES: readonly string[] = ["Asia/Dubai", "Asia/Muscat"];

/** The route's start for a device time zone, or null (no zone, a Gulf zone, a zone not in the table). */
export function originOf(zone: string | null | undefined): Origin | null {
  if (!zone || GULF_ZONES.includes(zone)) return null;
  const place = Object.hasOwn(ORIGINS, zone) ? ORIGINS[zone] : undefined;
  if (!place) return null;
  const [region, lat, lon] = place;
  return { zone, region, lat, lon, at: project(lat, lon) };
}

/** Great-circle distance to Dubai, in whole tens of kilometres (an instrument, not a survey). */
export function distanceToDubaiKm(lat: number, lon: number): number {
  const R = 6371;
  const rad = Math.PI / 180;
  const [la2, lo2] = DUBAI_LAT_LON;
  const dLat = (la2 - lat) * rad;
  const dLon = (lo2 - lon) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat * rad) * Math.cos(la2 * rad) * Math.sin(dLon / 2) ** 2;
  const km = 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  return Math.round(km / 10) * 10;
}

/* ------------------------------------------------------------------ the route */

/**
 * The control point of the route's curve: it bows to the north (up the map), like a great circle in
 * the northern hemisphere, by a quarter of the route's length.
 */
export function controlPoint(o: MapPoint, d: MapPoint): MapPoint {
  const dx = d.x - o.x;
  const dy = d.y - o.y;
  const len = Math.hypot(dx, dy);
  const mid = { x: (o.x + d.x) / 2, y: (o.y + d.y) / 2 };
  if (len === 0) return mid;
  let nx = -dy / len;
  let ny = dx / len;
  // the normal that points up (north); on a north-south route, the one that points west
  if (ny > 0 || (ny === 0 && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }
  const k = 0.24 * len;
  return { x: mid.x + nx * k, y: mid.y + ny * k };
}

/** A point on the quadratic curve o → c → d at `t`, and its heading in degrees (0 = east). */
export function quadAt(
  o: MapPoint,
  c: MapPoint,
  d: MapPoint,
  t: number,
): MapPoint & { angle: number } {
  const u = 1 - t;
  const x = u * u * o.x + 2 * u * t * c.x + t * t * d.x;
  const y = u * u * o.y + 2 * u * t * c.y + t * t * d.y;
  const tx = 2 * u * (c.x - o.x) + 2 * t * (d.x - c.x);
  const ty = 2 * u * (c.y - o.y) + 2 * t * (d.y - c.y);
  return { x, y, angle: (Math.atan2(ty, tx) * 180) / Math.PI };
}

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();
const pt = (p: MapPoint) => `${f2(p.x)} ${f2(p.y)}`;

/** The curve split at `t`: the flown part (o → t) and the part ahead (t → d), as SVG path data. */
export function quadSplit(o: MapPoint, c: MapPoint, d: MapPoint, t: number): [string, string] {
  const a = { x: o.x + (c.x - o.x) * t, y: o.y + (c.y - o.y) * t };
  const b = { x: c.x + (d.x - c.x) * t, y: c.y + (d.y - c.y) * t };
  const m = quadAt(o, c, d, t);
  return [`M${pt(o)}Q${pt(a)} ${pt(m)}`, `M${pt(m)}Q${pt(b)} ${pt(d)}`];
}

/* ------------------------------------------------------------------ the view */

/** A window onto the map: its top-left corner and size, in map units. */
export interface View {
  x0: number;
  y0: number;
  vw: number;
  vh: number;
}

/** The map box's size in CSS px at its nominal width, per screen (the board's 1200 × 540 and 350 × 260). */
export const BOX = {
  desktop: { w: 1200, h: 540 },
  phone: { w: 350, h: 260 },
} as const;
export type BoxKind = keyof typeof BOX;

/** How far the route's ends keep from the box's edge, in px at the nominal width (Dubai's halo is 26). */
const EDGE_PX = 30;
/** The narrowest view in map units (the board's Riyadh frames: 110 on a desktop, 84 on a phone). */
const MIN_VW: Readonly<Record<BoxKind, number>> = { desktop: 110, phone: 84 };
/** The share of the route's width and height the view takes (the board's London frames). */
const SPAN: Readonly<Record<BoxKind, { x: number; y: number }>> = {
  desktop: { x: 1.62, y: 1.22 },
  phone: { x: 1.45, y: 1.8 },
};

function around(cx: number, cy: number, vw: number, kind: BoxKind): View {
  const { w, h } = BOX[kind];
  const vh = (vw * h) / w;
  return { x0: cx - vw / 2, y0: cy - vh / 2, vw, vh };
}

/** Whether a point keeps `EDGE_PX` from every edge of the view, at the box's nominal size. */
export function clearOfEdges(v: View, p: MapPoint, kind: BoxKind): boolean {
  const s = BOX[kind].w / v.vw;
  const m = EDGE_PX / s;
  return p.x - v.x0 >= m && v.x0 + v.vw - p.x >= m && p.y - v.y0 >= m && v.y0 + v.vh - p.y >= m;
}

/** No route: the view that frames where academy data is stored (Milan) and our office (Dubai). */
export function homeView(kind: BoxKind): View {
  return routeView(HELSINKI, kind);
}

/** The view that frames the route from `o` to Dubai, both ends clear of the edges. */
export function routeView(o: MapPoint, kind: BoxKind): View {
  const { w, h } = BOX[kind];
  const aspect = w / h;
  const dx = Math.abs(DUBAI.x - o.x);
  const dy = Math.abs(DUBAI.y - o.y);
  let vw = Math.max(dx * SPAN[kind].x, dy * SPAN[kind].y * aspect, MIN_VW[kind]);
  const cx = (o.x + DUBAI.x) / 2;
  // a little room above the middle for the curve's bow
  const cy = (o.y + DUBAI.y) / 2 - (vw / aspect) * 0.02;
  let v = around(cx, cy, vw, kind);
  for (let i = 0; i < 12 && !(clearOfEdges(v, o, kind) && clearOfEdges(v, DUBAI, kind)); i++) {
    vw *= 1.1;
    v = around(cx, (o.y + DUBAI.y) / 2 - (vw / aspect) * 0.02, vw, kind);
  }
  return v;
}

/** A map point in percent of the box (left, top), so the marks scale with the map at any width. */
export function percentOf(v: View, p: MapPoint): { left: string; top: string } {
  const pc = (n: number) => `${(Math.round(n * 10000) / 100).toString()}%`;
  return { left: pc((p.x - v.x0) / v.vw), top: pc((p.y - v.y0) / v.vh) };
}

/** Whether a point is inside the view with a margin (a city light draws only when its glow fits). */
export function insideView(v: View, p: MapPoint, margin = 0): boolean {
  return (
    p.x > v.x0 + margin &&
    p.x < v.x0 + v.vw - margin &&
    p.y > v.y0 + margin &&
    p.y < v.y0 + v.vh - margin
  );
}

/** The route's curve is checked at this many steps for the academy-data mark's clearance. */
const CURVE_STEPS = 48;

/**
 * Whether the academy-data mark (Milan) is drawn in the view `v`: only where it keeps clear of the
 * box's edges and 30 px from Dubai's mark. With a route, on a desktop only (on a phone it is left
 * to the facts below the map, the board's rule), and only where it keeps 60 px from the route's
 * start and 24 px from the route's curve, so it meets neither the start's label, the route nor the
 * plane (a route from the east or the Gulf frames no Milan at all).
 */
export function showDataPlace(o: MapPoint | null, kind: BoxKind, v: View): boolean {
  const s = BOX[kind].w / v.vw;
  if (!clearOfEdges(v, HELSINKI, kind)) return false;
  if (Math.hypot(DUBAI.x - HELSINKI.x, DUBAI.y - HELSINKI.y) * s < 30) return false;
  if (!o) return true;
  if (kind === "phone") return false;
  if (Math.hypot(o.x - HELSINKI.x, o.y - HELSINKI.y) * s < 60) return false;
  const c = controlPoint(o, DUBAI);
  for (let i = 0; i <= CURVE_STEPS; i++) {
    const p = quadAt(o, c, DUBAI, i / CURVE_STEPS);
    if (Math.hypot(p.x - MILAN.x, p.y - MILAN.y) * s < 24) return false;
  }
  return true;
}

/** City lights: decorative, from the board (inside the view only, hidden from readers). */
export const LIGHTS: readonly MapPoint[] = [
  { x: 866.5, y: 345.4 },
  { x: 842, y: 322 },
  { x: 857, y: 337.5 },
  { x: 889, y: 350.5 },
  { x: 803, y: 360 },
  { x: 757, y: 296 },
  { x: 734, y: 237 },
  { x: 624, y: 207 },
  { x: 633, y: 183 },
  { x: 826, y: 293 },
  { x: 862, y: 280 },
  { x: 944, y: 352 },
  { x: 762, y: 245 },
  { x: 712, y: 262 },
  { x: 668, y: 248 },
  { x: 668, y: 180 },
  { x: 680, y: 199 },
  { x: 781, y: 283 },
  { x: 786, y: 296 },
  { x: 803, y: 340 },
  { x: 848, y: 337 },
  { x: 828, y: 349 },
  { x: 860.9, y: 341.4 },
  { x: 613, y: 189.5 },
];

/* ------------------------------------------------------------------ the first-view motion */

/** The route draws from the origin, then the plane flies to its resting place (the board's motion). */
export const DRAW_MS = 900;
export const FLY_MS = 1600;

/**
 * The flight at `ms` after it starts: how much of the route is drawn (0–1) and where the plane is
 * (0–`REST_T`), the fly eased by `ease` (the kit's --ease-burst). At `DRAW_MS + FLY_MS` and after:
 * the resting state, which is also the reduced-motion frame.
 */
export function flightFrame(ms: number, ease: (x: number) => number): { drawn: number; t: number } {
  if (ms <= 0) return { drawn: 0, t: 0 };
  if (ms < DRAW_MS) return { drawn: ms / DRAW_MS, t: 0 };
  const p = Math.min(1, (ms - DRAW_MS) / FLY_MS);
  return { drawn: 1, t: p >= 1 ? REST_T : REST_T * ease(p) };
}

/* ------------------------------------------------------------------ the clock */

/** Dubai's time and weekday for an instant: "14:32" in Latin digits, the weekday Monday first (0–6). */
export function dubaiClock(at: Date): { hhmm: string; day: number } {
  const d = new Date(at.getTime() + DUBAI_OFFSET_MIN * 60_000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return { hhmm: `${hh}:${mm}`, day: (d.getUTCDay() + 6) % 7 };
}

/** The device's own time, "10:32" in Latin digits. */
export function localHhmm(at: Date): string {
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/** How many minutes Dubai is ahead of the device's clock at that instant (negative: behind). */
export function dubaiAheadMinutes(at: Date): number {
  return DUBAI_OFFSET_MIN + at.getTimezoneOffset();
}

/** The signed hours of a minute difference, as an instrument reads them: "+4", "-1.5", "0". */
export function signedHours(minutes: number): string {
  if (minutes === 0) return "0";
  const h = Math.round((Math.abs(minutes) / 60) * 100) / 100;
  return `${minutes > 0 ? "+" : "-"}${h}`;
}

/** Milliseconds to the next whole minute (the clock changes once a minute, on the minute). */
export function msToNextMinute(at: Date): number {
  return 60_000 - (at.getTime() % 60_000);
}

/** The Monday-first week index (0–6) of a JavaScript weekday (0 = Sunday). */
export const mondayFirst = (jsDay: number) => (jsDay + 6) % 7;

/** A `{n}` template filled; the parts before and after the number, for a big number and its unit. */
export function fillN(
  template: string,
  n: string,
): { text: string; before: string; after: string } {
  const i = template.indexOf("{n}");
  if (i < 0) return { text: template, before: "", after: template };
  const before = template.slice(0, i).trim();
  const after = template.slice(i + 3).trim();
  return { text: template.replace("{n}", n), before, after };
}

/** A template's `{name}` placeholders filled (unknown names stay as written). */
export function fillAll(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (all, k: string) =>
    Object.hasOwn(values, k) ? values[k] : all,
  );
}
