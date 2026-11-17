"use client";

import { ArrowUpRightFromSquare, ChevronDown, MapPin } from "@gravity-ui/icons";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import type { HomeAcademySite, HomeWebsitesSection } from "@/lib/marketing/content";

import { BrowserFrame } from "../../kit/frames";

/** The frame changes academy every 4 s, three times (board LandHomeV3P4), then rests on the first. */
const STEP_MS = 4000;
const CHANGES = 3;

const fill = (s: string, v: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

/** A crest drawn with CSS (a shield with a chevron, a roundel with two seams, a diamond with a knot). */
function Crest({ a }: { a: HomeAcademySite }) {
  return (
    <span aria-hidden="true" className="h3w-crest" data-crest={a.crest}>
      <b>{a.initials}</b>
    </span>
  );
}

/** One academy's public site. Its colours are variables; the page itself is the same site. */
function Site({ a, words }: { a: HomeAcademySite; words: HomeWebsitesSection["words"] }) {
  return (
    <div
      className="h3w-site"
      data-lines={a.lines}
      style={
        {
          "--sg": a.ground,
          "--sa": a.accent,
          "--sk": a.button,
        } as CSSProperties
      }
    >
      <div className="h3w-bar">
        <Crest a={a} />
        <b className="h3w-name">{a.name}</b>
        <span className="h3w-nav">
          <span>{words.timetable}</span>
          <span>{words.branches}</span>
        </span>
        <span className="h3w-btn">{a.cta}</span>
      </div>
      <div className="h3w-hero">
        <span aria-hidden="true" className="h3w-lines" />
        <span className="h3w-h">{a.headline}</span>
        <span className="h3w-p">{a.body}</span>
        <span className="h3w-row2">
          <span className="h3w-btn">{a.cta}</span>
          <span className="h3w-lk">{words.seeTimetable}</span>
        </span>
      </div>
      <div className="h3w-mid">
        <div className="h3w-week">
          <span className="h3w-h4">{words.thisWeek}</span>
          <ul>
            {a.rows.map((r) => (
              <li key={r.time} style={{ "--rc": r.color } as CSSProperties}>
                <i />
                <span className="t">{r.time}</span>
                <span className="n">{r.name}</span>
                <span className="p">{r.place}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="h3w-book">
          <span className="h3w-h4">{a.cta}</span>
          <span className="h3w-fl">
            <small>{words.sport}</small>
            <span className="in">
              <span>{a.sport}</span>
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </span>
          </span>
          <span className="h3w-slots">
            <span className="on">{a.slots[0]}</span>
            <span>{a.slots[1]}</span>
          </span>
          <span className="h3w-btn block">{fill(words.bookSlot, { slot: a.slots[0] })}</span>
        </div>
      </div>
      <div className="h3w-br">
        {a.branches.map((b) => (
          <span key={b} className="h3w-brc">
            <span className="b">
              <MapPin aria-hidden="true" className="size-3.5" />
              {b}
            </span>
            <span className="d">
              {words.directions}
              <ArrowUpRightFromSquare aria-hidden="true" className="size-3 rtl:-scale-x-100" />
            </span>
          </span>
        ))}
      </div>
      <div className="h3w-ft">
        <span>{a.contact}</span>
        <span>{words.poweredBy}</span>
      </div>
    </div>
  );
}

/**
 * The academy-website frame. Three invented academies are stacked; the next one is revealed from the
 * start edge (a clip, 500 ms) every 4 s, three times, and the address in the bar changes with it; then
 * it rests on the first academy. It waits while the pointer or focus is on it, off screen and in a
 * hidden tab; with reduced motion it shows the first academy and never moves.
 */
export function AcademyFrame({
  academies,
  words,
  alt,
}: {
  academies: HomeAcademySite[];
  words: HomeWebsitesSection["words"];
  alt: string;
}) {
  const [index, setIndex] = useState(0);
  const [changes, setChanges] = useState(0);
  const [z, setZ] = useState<number[]>(() => academies.map((_, i) => (i === 0 ? 1 : 0)));
  const [held, setHeld] = useState(false);
  const [seen, setSeen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reduced, setReduced] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    const vis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", vis);
    const io = new IntersectionObserver((es) => setSeen(Boolean(es[0]?.isIntersecting)), {
      threshold: 0.4,
    });
    if (box.current) io.observe(box.current);
    return () => {
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", vis);
      io.disconnect();
    };
  }, []);

  useEffect(() => {
    if (reduced || held || hidden || !seen || changes >= CHANGES) return;
    const t = window.setTimeout(() => {
      const next = (index + 1) % academies.length;
      setZ((prev) => prev.map((v, i) => (i === next ? Math.max(...prev) + 1 : v)));
      setIndex(next);
      setChanges((c) => c + 1);
    }, STEP_MS);
    return () => window.clearTimeout(t);
  }, [reduced, held, hidden, seen, changes, index, academies.length]);

  const current = academies[index];
  if (!current) return null;
  return (
    <div
      ref={box}
      aria-label={alt}
      className="h3w-frame"
      role="img"
      tabIndex={0}
      onBlur={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
    >
      <BrowserFrame bar="address" theme="light" url={current.host}>
        <div aria-hidden="true" className="h3w-view">
          {academies.map((a, i) => (
            <div
              key={a.key}
              className="h3w-pg"
              data-enter={i === index && changes > 0 ? "" : undefined}
              style={{ zIndex: z[i] ?? 0 }}
            >
              <Site a={a} words={words} />
            </div>
          ))}
        </div>
      </BrowserFrame>
    </div>
  );
}
