"use client";

import { ArrowUpRightFromSquare, ChevronDown, MapPin } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useCallback, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Radio, RadioGroup } from "react-aria-components";

import type { HomeAcademySite, HomeWebsitesSection } from "@/src/constants/marketing/content";

import { ExampleNote, ExamplePress, useExampleNote, useIdleReset } from "#components/land/kit/example-press";
import { BrowserFrame } from "#components/land/kit/frames";
import { useDemoInView, useLoop } from "#components/land/kit/in-view";

/** The frame changes academy every 4 s while on screen (board LandHomeV3P4; ACA-2384), the first
 * change 1.2 s after it comes into view. */
const STEP_MS = 4000;
const FIRST_MS = 1200;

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

/**
 * One academy's public site. Its colours are variables; the page itself is the same site. The site on
 * top (`live`) answers a press (ui.md "Frames"): the two slots are a real radio group and the booking
 * button follows the chosen one; every other button or link answers with the example note. The sites
 * under it are drawn inert.
 */
function Site({
  a,
  words,
  live,
  slot,
  onSlot,
  onNote,
}: {
  a: HomeAcademySite;
  words: HomeWebsitesSection["words"];
  live: boolean;
  slot: 0 | 1;
  onSlot: (slot: 0 | 1) => void;
  onNote: () => void;
}) {
  /** A pressable part: a real button on the live site, the picture's plain element under it. */
  const press = (className: string, children: ReactNode) =>
    live ? (
      <ExamplePress className={className} onNote={onNote}>
        {children}
      </ExamplePress>
    ) : (
      <span className={className}>{children}</span>
    );
  const chosen = a.slots[slot];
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
          {press("h3w-navl", words.timetable)}
          {press("h3w-navl", words.branches)}
        </span>
        {press("h3w-btn", a.cta)}
      </div>
      <div className="h3w-hero">
        <span aria-hidden="true" className="h3w-lines" />
        <span className="h3w-h">{a.headline}</span>
        <span className="h3w-p">{a.body}</span>
        <span className="h3w-row2">
          {press("h3w-btn", a.cta)}
          {press("h3w-lk", words.seeTimetable)}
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
            {press(
              "in",
              <>
                <span>{a.sport}</span>
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </>,
            )}
          </span>
          {live ? (
            <RadioGroup
              aria-label={a.cta}
              className="h3w-slots"
              orientation="horizontal"
              value={String(slot)}
              onChange={(v) => onSlot(v === "1" ? 1 : 0)}
            >
              {a.slots.map((s, i) => (
                <Radio
                  key={s}
                  className={({ isSelected }) => cn("h3w-slot", isSelected && "on") ?? ""}
                  value={String(i)}
                >
                  {s}
                </Radio>
              ))}
            </RadioGroup>
          ) : (
            <span className="h3w-slots">
              <span className="h3w-slot on">{a.slots[0]}</span>
              <span className="h3w-slot">{a.slots[1]}</span>
            </span>
          )}
          {press("h3w-btn block", fill(words.bookSlot, { slot: chosen ?? a.slots[0] }))}
        </div>
      </div>
      <div className="h3w-br">
        {a.branches.map((b) => (
          <span key={b} className="h3w-brc">
            <span className="b">
              <MapPin aria-hidden="true" className="size-3.5" />
              {b}
            </span>
            {press(
              "d",
              <>
                {words.directions}
                <ArrowUpRightFromSquare aria-hidden="true" className="size-3 rtl:-scale-x-100" />
              </>,
            )}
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
 * start edge (a wipe, transform only) and the address in the bar changes with it: the crest, colours,
 * typeface and address go round 1.2 s after the frame comes into view, then every 4 s, for as long as
 * it is on screen (the landing's loop rule, kit/in-view.ts, ACA-2384). It pauses while the pointer or
 * focus is on it and in a hidden tab; off screen it goes back to the first academy, so it starts its
 * round again on return. With reduced motion it shows the first academy and never moves.
 *
 * The academy on top answers a press (ui.md "Frames"; local state only): a slot can be chosen and the
 * rest answers with the example note; a change goes back after 20 s untouched, or when the next
 * academy comes round. The frame is a labelled region; the sites under the top one are inert.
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
  const first = () => academies.map((_, i) => (i === 0 ? 1 : 0));
  const [index, setIndex] = useState(0);
  const [changes, setChanges] = useState(0);
  const [z, setZ] = useState<number[]>(first);
  const [slot, setSlot] = useState<0 | 1>(0);
  const [beat, setBeat] = useState(0);
  const [held, setHeld] = useState(false);
  const note = useExampleNote();
  const box = useRef<HTMLDivElement>(null);
  const demo = useDemoInView(box, {
    onLeave: () => {
      setIndex(0);
      setChanges(0);
      setZ(first());
      setSlot(0);
    },
  });
  const resetSlot = useCallback(() => setSlot(0), []);
  useIdleReset(slot !== 0, held, beat, resetSlot);

  useLoop(demo, {
    first: FIRST_MS,
    every: STEP_MS,
    onStep: () => {
      const next = (index + 1) % academies.length;
      setZ((prev) => prev.map((v, i) => (i === next ? Math.max(...prev) + 1 : v)));
      setIndex(next);
      setChanges((c) => c + 1);
      setSlot(0);
    },
  });

  const shown = demo.reduced ? 0 : index;
  const current = academies[shown];
  if (!current) return null;
  return (
    <div
      ref={box}
      aria-label={alt}
      className="h3w-frame relative"
      role="region"
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)))
          setHeld(false);
      }}
      onFocus={() => setHeld(true)}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHeld(true);
      }}
      onPointerLeave={() => {
        if (!box.current?.contains(document.activeElement)) setHeld(false);
      }}
    >
      <BrowserFrame bar="address" theme="light" url={current.host}>
        <div className="h3w-view">
          {academies.map((a, i) => (
            <div
              key={a.key}
              aria-hidden={i === shown ? undefined : true}
              className="h3w-pg"
              data-enter={i === shown && changes > 0 && !demo.reduced ? "" : undefined}
              inert={i !== shown}
              style={{ zIndex: demo.reduced ? (i === 0 ? 1 : 0) : (z[i] ?? 0) }}
            >
              <Site
                a={a}
                live={i === shown}
                slot={i === shown ? slot : 0}
                words={words}
                onNote={() => {
                  note.show();
                  setBeat((b) => b + 1);
                }}
                onSlot={(v) => {
                  setSlot(v);
                  setBeat((b) => b + 1);
                }}
              />
            </div>
          ))}
        </div>
      </BrowserFrame>
      <ExampleNote text={note.text} />
    </div>
  );
}
