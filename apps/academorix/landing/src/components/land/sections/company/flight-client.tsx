"use client";

/**
 * The night-flight screen of the Contact page's "Where we are" (ACA-2941, board ContactMap B): a
 * seat-back moving map from the visitor's time zone to our office in Dubai, and its instruments.
 *
 * - The route's start is the device's time zone (`Intl`), read here and never sent. No zone the map
 *   knows, or a Gulf zone: no route, the plane rests at Dubai, the map frames Milan (where academy
 *   data is stored, for now: legal v1.0.5) and Dubai. The server render (and a page without
 *   JavaScript) is that frame.
 * - Motion (board): the first time the screen comes into view, the route draws from its start
 *   (900 ms), then the plane flies to its resting place over the route (1.6 s, --ease-burst) and
 *   stops. Nothing loops. Scrolled away or the tab hidden mid-flight, it shows the resting state on
 *   return, never a replay. Reduced motion: the resting state from the first frame (board BStill).
 * - The clock reads Dubai time from the device clock, minutes only, and changes once a minute while
 *   the screen is in view and the tab visible (also under reduced motion); never a live region.
 * - The map is a picture with words: the box is `role="img"` with the route in words, the marks and
 *   lights are hidden from readers, and every instrument is a term and a value (a description list),
 *   so the meaning never rests on the picture. The working-day status is an icon and words.
 * - Geography never mirrors: marks and labels sit on physical left / top in percent of the box, so
 *   they scale with the map at any width.
 */
import { Check, Clock, Moon } from "@gravity-ui/icons";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { CompanyFlight } from "@/src/constants/marketing/content";
import type { Locale } from "@/src/functions/i18n/locale.function";

import { useDemoInView, useTabHidden } from "../../kit/in-view";
import { ease } from "../../kit/motion-tokens";
import { WORLD_LAND } from "../trust/world";
import {
  BOX,
  DRAW_MS,
  FLY_MS,
  DUBAI,
  LIGHTS,
  MILAN,
  REST_T,
  controlPoint,
  distanceToDubaiKm,
  dubaiAheadMinutes,
  dubaiClock,
  fillAll,
  fillN,
  flightFrame,
  homeView,
  insideView,
  localHhmm,
  msToNextMinute,
  originOf,
  percentOf,
  quadAt,
  quadSplit,
  routeView,
  showDataPlace,
  signedHours,
  type BoxKind,
  type MapPoint,
  type View,
} from "./flight-geo";

/** The phone frame below this width (the CSS switches the box's shape at the same line). */
const PHONE = "(max-width: 767px)";
const burst = ease("burst");
const REST = { drawn: 1, t: REST_T } as const;

const noop = () => () => {};
/** The device's time zone, on the client only (the server and the first paint have none). */
function useDeviceZone(): string | null {
  return useSyncExternalStore(
    noop,
    () => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
      } catch {
        return null;
      }
    },
    () => null,
  );
}

function subscribePhone(fn: () => void) {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}
function usePhone(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

/** A region's name in the page's language ("United Kingdom", "المملكة المتحدة"), else its code. */
function regionName(locale: Locale, region: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(region) ?? region;
  } catch {
    return region;
  }
}

/** Dubai's weekday in the page's language ("Tuesday"). */
function dubaiWeekday(locale: Locale, at: Date): string {
  try {
    return new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "Asia/Dubai" }).format(at);
  } catch {
    return "";
  }
}

/** A whole number in the page's language with Latin digits ("5,470"). */
function latinNumber(locale: Locale, n: number): string {
  try {
    return new Intl.NumberFormat(`${locale}-u-nu-latn`).format(n);
  } catch {
    return String(n);
  }
}

type Anchor = "tl" | "tr" | "bl" | "br";

/** A map label beside a point: `anchor` is the label's corner at the point plus a px offset. */
function Label({
  view,
  at,
  dx,
  dy,
  anchor,
  title,
  sub,
  home,
}: {
  view: View;
  at: MapPoint;
  dx: number;
  dy: number;
  anchor: Anchor;
  title: string;
  sub: string;
  home?: boolean;
}) {
  const { left, top } = percentOf(view, at);
  const x = `calc(${left} + ${dx}px)`;
  const y = `calc(${top} + ${dy}px)`;
  // rtl-physical: geography never mirrors; the label's corner sits on the map's own left / top
  const style =
    anchor === "tl"
      ? { left: x, top: y }
      : anchor === "tr"
        ? { right: `calc(100% - ${x})`, top: y }
        : anchor === "bl"
          ? { left: x, bottom: `calc(100% - ${y})` }
          : { right: `calc(100% - ${x})`, bottom: `calc(100% - ${y})` };
  return (
    <span className={home ? "cm-lab is-home" : "cm-lab"} style={style}>
      <b>{title}</b>
      <span>{sub}</span>
    </span>
  );
}

/** A mark's anchor: a zero-size box at the point (rtl-physical: map coordinates never mirror). */
function Mark({ view, at, kind }: { view: View; at: MapPoint; kind: "home" | "data" | "orig" }) {
  const { left, top } = percentOf(view, at);
  return (
    <span className={`cm-mk is-${kind}`} style={{ left, top }}>
      {kind === "home" ? <i className="halo" /> : null}
      <i className="core" />
      {kind === "data" ? (
        <svg focusable="false" viewBox="0 0 24 24">
          <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3M4 5c0 1.7 3.6 3 8 3s8-1.3 8-3-3.6-3-8-3-8 1.3-8 3z" />
        </svg>
      ) : null}
    </span>
  );
}

export function FlightScreen({ words, locale }: { words: CompanyFlight; locale: Locale }) {
  const ref = useRef<HTMLDivElement>(null);
  const patternId = `cm-dots-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const zone = useDeviceZone();
  const phone = usePhone();
  const hidden = useTabHidden();
  const origin = useMemo(() => originOf(zone), [zone]);

  // the first-view flight: once per page view; leaving mid-flight ends it at rest
  const started = useRef(false);
  const [done, setDone] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const demo = useDemoInView(ref, {
    hold: false,
    onLeave: () => {
      if (started.current) setDone(true);
    },
  });
  const { entered, inView, reduced, markChange } = demo;

  useEffect(() => {
    if (!entered || done || reduced || !origin) return;
    started.current = true;
    markChange();
    let raf = 0;
    let t0 = 0;
    const step = (now: number) => {
      if (!t0) t0 = now;
      const ms = now - t0;
      if (ms >= DRAW_MS + FLY_MS) {
        setDone(true);
        return;
      }
      setElapsed(ms);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [entered, done, reduced, origin, markChange]);

  // the clock: read once on mount, then on every minute while in view and the tab is visible
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => setNow(new Date()), 0);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!inView || hidden) return;
    let t = window.setTimeout(function tick() {
      setNow(new Date());
      t = window.setTimeout(tick, msToNextMinute(new Date()));
    }, 0);
    return () => window.clearTimeout(t);
  }, [inView, hidden]);

  const kind: BoxKind = phone ? "phone" : "desktop";
  const view = origin ? routeView(origin.at, kind) : homeView(kind);
  const s = BOX[kind].w / view.vw;
  const frame = !origin || reduced || done ? REST : flightFrame(elapsed, burst);
  const c = origin ? controlPoint(origin.at, DUBAI) : null;
  const dataPlace = showDataPlace(origin?.at ?? null, kind, view);
  const east = origin ? origin.at.x > DUBAI.x : false;
  const originName = origin ? regionName(locale, origin.region) : null;
  const km = origin ? distanceToDubaiKm(origin.lat, origin.lon) : null;

  // the route: drawn from its start, then flown (lime) behind the plane and dotted ahead of it
  let ahead = "";
  let flown = "";
  let plane: (MapPoint & { angle: number }) | null = null;
  if (origin && c) {
    if (frame.drawn < 1) {
      if (frame.drawn > 0) ahead = quadSplit(origin.at, c, DUBAI, frame.drawn)[0];
    } else {
      const [a, b] = quadSplit(origin.at, c, DUBAI, Math.max(frame.t, 0.0001));
      flown = frame.t > 0 ? a : "";
      ahead = b;
      plane = quadAt(origin.at, c, DUBAI, frame.t);
    }
  }

  // city lights: decorative, drawn only when the whole glow is inside the view
  const rr = 2.6 / s;
  const lights = LIGHTS.filter((p) => insideView(view, p, rr * 3.2));
  const dot = 9 / s;

  const clock = now ? dubaiClock(now) : null;
  const working = clock ? Boolean(words.week.days[clock.day]?.on) : null;
  const aheadMin = now ? dubaiAheadMinutes(now) : null;
  const diffTerm =
    aheadMin === null
      ? words.ahead
      : aheadMin > 0
        ? words.ahead
        : aheadMin < 0
          ? words.behind
          : words.same;
  const hours = fillN(words.hours, aheadMin === null ? "" : signedHours(aheadMin));
  const dist = fillN(words.km, km === null ? "" : latinNumber(locale, km));
  const mapLabel = origin
    ? fillAll(words.mapRoute, {
        origin: originName ?? "",
        distance: km === null ? "" : latinNumber(locale, km),
      })
    : words.mapHome;

  return (
    <div ref={ref}>
      <div className="cm-mapbox">
        <div aria-label={mapLabel} className="cm-smap" role="img">
          <div aria-hidden="true" className="cm-sky" />
          <svg
            aria-hidden="true"
            className="cm-svg"
            focusable="false"
            preserveAspectRatio="xMidYMid slice"
            viewBox={`${view.x0} ${view.y0} ${view.vw} ${view.vh}`}
          >
            <defs>
              <pattern height={dot} id={patternId} patternUnits="userSpaceOnUse" width={dot}>
                <circle className="cm-dot" cx={dot / 2} cy={dot / 2} r={dot * 0.2} />
              </pattern>
            </defs>
            <path className="cm-land" d={WORLD_LAND} />
            <path d={WORLD_LAND} fill={`url(#${patternId})`} />
            {lights.map((p) => (
              <g key={`${p.x}-${p.y}`}>
                <circle className="cm-glow" cx={p.x} cy={p.y} r={rr * 3.2} />
                <circle className="cm-light" cx={p.x} cy={p.y} r={rr} />
              </g>
            ))}
            {ahead ? (
              <path className="cm-ahead" d={ahead} vectorEffect="non-scaling-stroke" />
            ) : null}
            {flown ? (
              <path className="cm-flown" d={flown} vectorEffect="non-scaling-stroke" />
            ) : null}
          </svg>
          <div aria-hidden="true" className="cm-layer">
            {origin ? <Mark at={origin.at} kind="orig" view={view} /> : null}
            {dataPlace ? <Mark at={MILAN} kind="data" view={view} /> : null}
            <Mark at={DUBAI} kind="home" view={view} />
            {plane ? (
              <span className="cm-plane" style={percentOf(view, plane)}>
                <span style={{ rotate: `${(plane.angle + 90).toFixed(1)}deg` }}>
                  <svg focusable="false" viewBox="0 0 24 24">
                    <path d="M12 1.5l1.7 1.9v6.3L22 14.6v2.2l-8.3-2.5v4.6l2.4 1.8V23L12 22l-4.1 1v-2.3l2.4-1.8v-4.6L2 16.8v-2.2l8.3-4.9V3.4z" />
                  </svg>
                </span>
              </span>
            ) : null}
            {origin && originName ? (
              <Label
                anchor={phone ? (east ? "br" : "bl") : east ? "tl" : "tr"}
                at={origin.at}
                dx={phone ? (east ? -12 : 12) : east ? 16 : -16}
                dy={phone ? -10 : 10}
                sub={words.yourZone}
                title={originName}
                view={view}
              />
            ) : null}
            <Label
              anchor={phone ? (east ? "bl" : "br") : east ? "tr" : "bl"}
              at={DUBAI}
              dx={phone ? (east ? 18 : -18) : east ? -30 : 30}
              dy={phone ? -10 : origin && east ? 12 : -8}
              home
              sub={words.office}
              title={words.dubai}
              view={view}
            />
            {dataPlace ? (
              <Label
                anchor="tl"
                at={MILAN}
                dx={phone ? 12 : 16}
                dy={phone ? 8 : 10}
                sub={words.stored}
                title={words.doha}
                view={view}
              />
            ) : null}
          </div>
        </div>
        <div className="cm-sbar">
          {working === null ? null : working ? (
            <span className="cm-status is-ok">
              <Check aria-hidden="true" />
              {words.working}
            </span>
          ) : (
            <span className="cm-status is-off">
              <Moon aria-hidden="true" />
              {words.weekend}
            </span>
          )}
          <span className="cm-zone">
            <Clock aria-hidden="true" />
            {words.gulfTime}
          </span>
        </div>
      </div>
      <dl className="cm-inst">
        <div>
          <dt>{words.destination}</dt>
          <dd>
            {words.destinationValue}
            <small>{words.office}</small>
          </dd>
        </div>
        <div>
          <dt>{words.timeIn}</dt>
          <dd>
            <time className="cm-big" dateTime={clock?.hhmm} dir="ltr">
              {clock ? clock.hhmm : "--:--"}
            </time>
            <small>
              {now ? `${dubaiWeekday(locale, now)} · ` : ""}
              <bdi dir="ltr">{words.zone}</bdi>
            </small>
          </dd>
        </div>
        <div>
          <dt>{words.yourTime}</dt>
          <dd>
            <span className="cm-big" dir="ltr">
              {now ? localHhmm(now) : "--:--"}
            </span>
            <small>{originName ?? words.yourZone}</small>
          </dd>
        </div>
        <div>
          <dt>{diffTerm}</dt>
          <dd>
            <span className="cm-big">
              {hours.before ? <span className="cm-unit">{hours.before} </span> : null}
              <bdi dir="ltr">{aheadMin === null ? "--" : signedHours(aheadMin)}</bdi>
              {hours.after ? <span className="cm-unit"> {hours.after}</span> : null}
            </span>
          </dd>
        </div>
        {origin && km !== null ? (
          <div>
            <dt>{words.distance}</dt>
            <dd>
              <span className="cm-big">
                {dist.before ? <span className="cm-unit">{dist.before} </span> : null}
                <bdi dir="ltr">{latinNumber(locale, km)}</bdi>
                {dist.after ? <span className="cm-unit"> {dist.after}</span> : null}
              </span>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{words.reply}</dt>
          <dd className="is-ok">
            <Check aria-hidden="true" />
            <span>
              {words.replyValue}
              <small>{words.week.label}</small>
            </span>
          </dd>
        </div>
      </dl>
    </div>
  );
}
