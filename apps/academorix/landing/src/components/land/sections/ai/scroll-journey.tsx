"use client";

/**
 * Academorix AI at work, as one scroll. The screen pins a large stage; the page's scroll moves the
 * brand's bars from one picture to the next, so scrolling back plays everything backwards:
 *
 *   data swarming in → the football (the engine starts) → records in lanes → the asker's window →
 *   what is removed → the gate → the checks → the draft → the Sidekick mark → the morning brief →
 *   … → the camera → the match frame forming out of the bars → … → the shield → what is kept.
 *
 * Every chapter opens with the bars locking into a brand illustration; every step is a picture with
 * its interface pieces (`./scenes.tsx`) and its words beside it. All the words are in the page, in
 * order (headings h2 → h3 → h4), so a screen reader or a search engine reads the whole story; only
 * the one being shown is visible. Each chapter has an address (`/ai#vision`) and a link in the rail.
 *
 * The pin sits under the stuck product bar (the header is the site's headroom header: it hides on
 * scroll down and returns on any scroll up, as on every page), so the scroll
 * position is measured from the pin's own sticky offset. Reduced motion, short screens and high zoom
 * (where the pinned screen cannot hold a step's words) get a plain article instead (`ai.css`); the
 * scroll code stands down there. So does a page without script (`scripting: none`): every word,
 * every id on the same element, nothing moves. The pin is also a promise the script keeps: the
 * section is a plain article (every block in order, no stage, no rail, no reserved scroll) until
 * this component has mounted and marks its root `data-driver`, so a page whose script has not run
 * (a blocked or failed bundle, a capture before hydration) never shows one opening line over
 * thousands of pixels of empty Night (ACA-2816).
 *
 * The stage's canvas follows the landing's one in-view rule (`useDemoInView`, ACA-2385): it is made
 * the first time the stage is in view (25 % of it or 200 px; on an idle moment, at most
 * `START.journeyIdleMs` later), never on mount, so a plain article (no stage) never makes it; it
 * pauses when no part of the stage is on screen or the tab is hidden, and draws each picture at once
 * under reduced motion. The scroll itself, not a timer, moves the bars.
 *
 * The stage's pieces sit in a `kit/example-picture` box (ui.md "Frames": every product picture
 * answers a press), so its switches, segment and buttons answer and go back after 20 s untouched;
 * the canvas and the scan are pictures only (`aria-hidden`), as are the pieces without a control.
 */
import type { IllustrationShape } from "@academorix/brand/illustrations";
import { cn } from "@heroui/styles";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, RouterProvider } from "react-aria-components";

import type { AiSceneKey } from "@/src/constants/marketing/content/schema/land/ai.constant";
import type { ShipStatus } from "@/src/constants/marketing/content/schema/land.constant";

import { Status } from "../../kit/base";
import { ExamplePicture } from "../../kit/example-picture";
import { useExampleWords } from "../../kit/example-press";
import { useDemoInView, useTabHidden } from "../../kit/in-view";
import { useMounted } from "../../util/use-mounted";
import { Field, readPalette, type Formation } from "./field";
import { formationsFor, type PhotoGrid } from "./formations";
import { START } from "./motion";
import { Scenes } from "./scenes";
import { shapeFormation, swarm } from "./shapes";
import { textIndexes } from "./text-index";
import { splitMark } from "@/src/functions/marketing/mark-split.function";

export interface JourneyStepData {
  label: string;
  title: string;
  body: string;
  specs: string[];
  scene: AiSceneKey;
}

export interface JourneyChapterData {
  anchor: string;
  number: string;
  label: string;
  time: string;
  title: string;
  titleMark?: string;
  lede: string;
  /** The chapter's chip when it is not on sale yet (Coming, Beta), in the page's words. */
  status?: { kind: Exclude<ShipStatus, "shipped">; label: string };
  steps: JourneyStepData[];
}

/** Older `/ai` anchors and the chapter they open now (`sidekick` is the product bar's topic). */
const LEGACY: Record<string, string> = {
  engine: "how-it-works",
  assistant: "sidekick",
  "data-out": "sidekick",
  "coach-assistant": "sidekick",
  "academy-assistant": "sidekick",
  "athlete-assistant": "sidekick",
  "parent-summaries": "sidekick",
  "ai-coach": "sidekick",
  "ai-owner": "sidekick",
  "ai-athlete": "sidekick",
  "ai-parent": "sidekick",
  "video-analysis": "vision",
  "ai-video": "vision",
  principles: "safety",
  "ai-principles": "safety",
};

/**
 * Scroll per unit of weight, in small-viewport heights (the root's `--sj-unit`, read by ai.css).
 * Sized to the story: 30 keyframes at this unit are about 13 screens, not the 19 the first build
 * reserved (ACA-2816); each step still holds for about 20 % of a screen before it moves.
 */
const UNIT_SVH = 44;
/** Bars on the stage: fewer on small screens. */
const COUNT = { small: 220, large: 340 };

/** Whether the journey is a plain article (short screens, high zoom: the pin is not sticky). */
const isFlat = (pin: Element | null | undefined) =>
  !pin || getComputedStyle(pin).position !== "sticky";

type Key =
  | { kind: "intro"; text: number; weight: number }
  | { kind: "chapter"; c: number; text: number; weight: number }
  | { kind: "photo"; c: number; text: number; weight: number }
  | { kind: "step"; c: number; s: number; text: number; scene: AiSceneKey; weight: number };

function Marked({ title, mark }: { title: string; mark?: string }) {
  const m = splitMark(title, mark);
  if (!m) return title;
  return (
    <>
      {m.before}
      <span className="ld-hl">{m.mark}</span>
      {m.after}
    </>
  );
}

function sampleGrid(img: HTMLImageElement): PhotoGrid | null {
  const cols = 30;
  const rows = 20;
  const c = document.createElement("canvas");
  c.width = cols;
  c.height = rows;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g || !img.naturalWidth) return null;
  try {
    g.drawImage(img, 0, 0, cols, rows);
    const d = g.getImageData(0, 0, cols, rows).data;
    const lum = new Float32Array(cols * rows);
    for (let i = 0; i < cols * rows; i++)
      lum[i] = (0.2126 * d[i * 4]! + 0.7152 * d[i * 4 + 1]! + 0.0722 * d[i * 4 + 2]!) / 255;
    return { cols, rows, lum };
  } catch {
    return null;
  }
}

export function ScrollJourney({
  intro,
  chapters,
  shapes,
  stageText,
  credits,
  photoSrc,
  rtl,
  railLabel,
  stepLabel,
  chapterLabel,
  specsLabel,
}: {
  intro: { eyebrow?: string; title?: string; titleMark?: string; lede?: string; id: string };
  chapters: JourneyChapterData[];
  /** The brand illustration each chapter's bars take the shape of. */
  shapes: (readonly IllustrationShape[])[];
  stageText: Readonly<Record<string, string>>;
  credits: number[];
  photoSrc: string;
  /** Right to left: the canvas mirrors, so the world map is drawn mirrored to come out right. */
  rtl: boolean;
  railLabel: string;
  stepLabel: string;
  chapterLabel: string;
  specsLabel: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  /** False on the server and while hydrating: the section is the plain article until the script runs. */
  const driven = useMounted();
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rail = useRef<HTMLElement>(null);
  const field = useRef<Field | null>(null);
  const [active, setActive] = useState(0);
  /** How many bars the Field has (0 until it starts on idle). */
  const [bars, setBars] = useState(0);
  const [photoOn, setPhotoOn] = useState(false);
  /** The match photo's brightness, once sampled: the vision chapter's frame forms from it. */
  const [photo, setPhoto] = useState<PhotoGrid | null>(null);
  const t = useMemo(() => (k: string) => stageText[k] ?? "", [stageText]);
  const words = useExampleWords();
  // The one in-view rule (no hold: the scroll is the person's own, a hover holds nothing here).
  const demo = useDemoInView(stage, { hold: false });
  const hidden = useTabHidden();
  const { reduced, entered, inView } = demo;
  const reducedNow = useRef(reduced);
  useEffect(() => {
    reducedNow.current = reduced;
    field.current?.setStill(reduced);
  }, [reduced]);
  // Off screen or a hidden tab: the bars hold still (a move in progress settles when it comes back).
  const showing = inView && !hidden;
  const showingNow = useRef(showing);
  useEffect(() => {
    showingNow.current = showing;
    field.current?.setVisible(showing);
  }, [showing]);

  // The story as keyframes: what the bars show, which words are shown, how much scroll each takes.
  const keys = useMemo(() => {
    const out: Key[] = [{ kind: "intro", text: 0, weight: 0.8 }];
    let text = 1;
    chapters.forEach((ch, c) => {
      out.push({ kind: "chapter", c, text: text++, weight: 0.9 });
      ch.steps.forEach((st, s) => {
        if (st.scene === "vision-detect") out.push({ kind: "photo", c, text, weight: 0.7 });
        out.push({ kind: "step", c, s, text: text++, scene: st.scene, weight: 1 });
      });
    });
    return out;
  }, [chapters]);
  const starts = useMemo(() => {
    let at = 0;
    return keys.map((k) => {
      const s = at;
      at += k.weight;
      return s;
    });
  }, [keys]);
  const total = starts[starts.length - 1]! + keys[keys.length - 1]!.weight;
  const chapterStart = (c: number) =>
    starts[keys.findIndex((k) => k.kind === "chapter" && k.c === c)]!;

  // The formation of each keyframe, for the Field's bar count (and the photo once it is sampled).
  const formations = useMemo(() => {
    const n = bars;
    if (!n) return [] as Formation[];
    return keys.map((k) => {
      if (k.kind === "intro") return swarm(n, 3);
      if (k.kind === "chapter") return shapeFormation(shapes[k.c] ?? [], n);
      const input = { n, photo, figures: { credits }, mirror: rtl };
      if (k.kind === "photo") return formationsFor("vision-detect", input)[0]!;
      const list = formationsFor(k.scene, input);
      return list[list.length - 1]!;
    });
  }, [keys, shapes, credits, bars, photo, rtl]);

  // Make the Field the first time the stage is in view (on an idle moment); follow size and theme.
  useEffect(() => {
    const el = stage.current;
    const cv = canvas.current;
    if (!entered || !el || !cv) return;
    let cancelled = false;
    const cleanups: (() => void)[] = [];
    const start = () => {
      if (cancelled) return;
      let f: Field;
      try {
        f = new Field(cv, {
          count: el.clientWidth < 460 ? COUNT.small : COUNT.large,
          palette: readPalette(el),
          still: reducedNow.current,
        });
      } catch {
        return;
      }
      field.current = f;
      f.resize(el.clientWidth);
      f.setVisible(showingNow.current);
      // The journey is a dark band in both themes (cinema), so the bars glow lime.
      f.setGlow(Boolean(el.closest(".dark")));
      setBars(f.count);
      const ro = new ResizeObserver(() => f.resize(el.clientWidth));
      ro.observe(el);
      const mo = new MutationObserver(() => {
        f.setPalette(readPalette(el));
        f.setGlow(Boolean(el.closest(".dark")));
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      cleanups.push(() => {
        ro.disconnect();
        mo.disconnect();
        f.destroy();
      });
    };
    const hasIdle = typeof window.requestIdleCallback === "function";
    const idle = hasIdle
      ? window.requestIdleCallback(start, { timeout: START.journeyIdleMs })
      : globalThis.setTimeout(start, START.journeyFallbackMs);
    return () => {
      cancelled = true;
      if (hasIdle) window.cancelIdleCallback(idle as number);
      else globalThis.clearTimeout(idle);
      for (const c of cleanups) c();
      field.current = null;
    };
  }, [entered]);

  // The scroll drives everything: where we are between two keyframes, which words are shown.
  useEffect(() => {
    const el = track.current;
    if (!el || !driven) return;
    let raf = 0;
    let lastActive = -1;
    const pin = el.querySelector<HTMLElement>(".sj-pin");
    const frame = () => {
      raf = 0;
      const box = el.getBoundingClientRect();
      // A plain article (short screens, reduced motion): the pin lets go, nothing to move.
      if (isFlat(pin)) return;
      const run = Math.max(1, el.offsetHeight - (pin?.offsetHeight ?? window.innerHeight));
      // The pin sticks under the product bar: its sticky offset is where the scroll starts.
      const stickTop = pin ? parseFloat(getComputedStyle(pin).top) || 0 : 0;
      const p = Math.min(1, Math.max(0, (stickTop - box.top) / run));
      const s = p * total;
      let i = 0;
      while (i < keys.length - 1 && starts[i + 1]! <= s) i++;
      const local = (s - starts[i]!) / keys[i]!.weight;
      // Hold the first half of each keyframe, move to the next in the second half.
      let tt = i < keys.length - 1 ? Math.max(0, (local - 0.5) / 0.5) : 0;
      if (reducedNow.current) tt = tt < 0.5 ? 0 : 1;
      const now = tt < 0.5 ? i : Math.min(keys.length - 1, i + 1);
      const f = field.current;
      const a = formations[i];
      const b = formations[Math.min(keys.length - 1, i + 1)];
      if (f && a && b) f.scrub(a, b, tt);
      if (now !== lastActive) {
        lastActive = now;
        setActive(now);
      }
      // The rail: the chapter in view and how far through it.
      const r = rail.current;
      if (r) r.style.setProperty("--sj-p", String(p));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    frame();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [keys, starts, total, formations, driven]);

  // The match photo: asked for once the reader reaches the agents, sampled when it loads.
  const activeKey = keys[active]!;
  const reached = (name: string) => {
    const c = chapters.findIndex((ch) => ch.steps[0]?.scene.startsWith(name));
    return c >= 0 && "c" in activeKey && activeKey.c >= c;
  };
  if (!photoOn && (reached("agents") || reached("vision"))) setPhotoOn(true);

  // Older links (`/ai#principles`) land on their chapter. Only once the pin is in place (`driven`):
  // before that the section is the plain article, and the layout changes under the address.
  useEffect(() => {
    if (!driven) return;
    const land = () => {
      let hash = "";
      try {
        hash = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      const target = LEGACY[hash];
      const id = target && !document.getElementById(hash) ? target : hash;
      // On a plain article the chapter's own heading is the address.
      if (isFlat(track.current?.querySelector(".sj-pin")))
        document.getElementById(`${id}-title`)?.scrollIntoView();
      else if (id !== hash) document.getElementById(id)?.scrollIntoView();
    };
    land();
    window.addEventListener("hashchange", land);
    return () => window.removeEventListener("hashchange", land);
  }, [driven]);

  const textAt = useMemo(() => textIndexes(chapters.map((ch) => ch.steps.length)), [chapters]);
  const scene: AiSceneKey | null = activeKey.kind === "step" ? activeKey.scene : null;
  const activeChapter = "c" in activeKey ? activeKey.c : -1;
  // The product bar lights the chapter on the pinned stage (`data-chapter` on the root, read by the
  // bar's scroll-spy); it is told the moment the chapter changes, in step with this component.
  const chapterAnchor = chapters[activeChapter]?.anchor;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("land:journey-chapter", { detail: chapterAnchor }));
  }, [chapterAnchor]);
  const jump = (href: string) => {
    const id = href.replace(/^#/, "");
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: reducedNow.current ? "auto" : "smooth", block: "start" });
    window.history.replaceState(window.history.state, "", `#${id}`);
    // Move the reading position too, so a screen reader carries on from the chapter's heading.
    document.getElementById(`${id}-title`)?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={track}
      className="sj"
      data-chapter={chapterAnchor}
      data-chapters={chapters.map((ch) => ch.anchor).join(" ")}
      data-driver={driven ? "" : undefined}
      style={{ "--sj-w": total, "--sj-unit": `${UNIT_SVH}svh` } as React.CSSProperties}
    >
      {/* Each chapter's address sits where the chapter starts in the scroll. */}
      {chapters.map((ch, c) => (
        <span
          key={ch.anchor}
          aria-hidden="true"
          className="sj-anchor"
          id={ch.anchor}
          style={{ "--at": chapterStart(c) } as React.CSSProperties}
        />
      ))}
      <div className="sj-pin">
        <div className="sj-words">
          <header className="sj-block sj-intro" data-on={activeKey.text === 0 ? "" : undefined}>
            {intro.eyebrow ? <p className="ld-eyebrow">{intro.eyebrow}</p> : null}
            {intro.title ? (
              <h2 className="ld-h2" id={`${intro.id}-heading`}>
                <Marked mark={intro.titleMark} title={intro.title} />
              </h2>
            ) : null}
            {intro.lede ? <p className="sj-lede">{intro.lede}</p> : null}
          </header>
          {chapters.map((ch, c) => (
            <section key={ch.anchor} aria-labelledby={`${ch.anchor}-title`} className="sj-chapter">
              <div
                className="sj-block"
                data-on={activeKey.text === textAt.chapter[c] ? "" : undefined}
              >
                <p className="aj-meta">
                  <span className="sr-only">{chapterLabel} </span>
                  <span dir="ltr">{ch.number}</span>
                  <span aria-hidden="true" className="aj-meta-sep" />
                  {ch.time}
                  {ch.status ? (
                    <Status className="ms-2" kind={ch.status.kind}>
                      {ch.status.label}
                    </Status>
                  ) : null}
                </p>
                <h3 className="ld-h2 sj-chapter-title" id={`${ch.anchor}-title`} tabIndex={-1}>
                  <Marked mark={ch.titleMark} title={ch.title} />
                </h3>
                <p className="sj-lede">{ch.lede}</p>
              </div>
              {ch.steps.map((st, s) => (
                <article
                  key={st.scene}
                  className="sj-block sj-step"
                  data-on={activeKey.text === textAt.steps[c]?.[s] ? "" : undefined}
                >
                  <p className="aj-meta">
                    <span className="sr-only">{stepLabel} </span>
                    <span dir="ltr">{`${Number(ch.number)}.${s + 1}`}</span>
                    <span aria-hidden="true" className="aj-meta-sep" />
                    {st.label}
                  </p>
                  <h4 className="ld-h3">{st.title}</h4>
                  <p className="sj-body">{st.body}</p>
                  {st.specs.length ? (
                    <>
                      <p className="aj-specs-h">{specsLabel}</p>
                      <ul className="aj-specs-list">
                        {st.specs.map((sp) => (
                          <li key={sp}>{sp}</li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </article>
              ))}
            </section>
          ))}
        </div>

        <div className="sj-stage-wrap">
          <div
            ref={stage}
            className="aj-stage sj-stage"
            data-ready={bars ? "" : undefined}
            data-scene={scene ?? "none"}
          >
            <canvas ref={canvas} aria-hidden="true" className="aj-canvas" />
            <ExamplePicture label={words.console} style={{ position: "absolute", inset: 0 }}>
              <Scenes
                photoSrc={photoOn ? photoSrc : ""}
                scene={(scene ?? "none") as AiSceneKey}
                t={t}
                onPhoto={(img) => {
                  if (!photo) setPhoto(sampleGrid(img));
                }}
              />
            </ExamplePicture>
            {/* The AI scan: one sweep across the picture each time it changes. */}
            <i key={active} aria-hidden="true" className="sj-scan" />
          </div>
        </div>

        <nav ref={rail} aria-label={railLabel} className="sj-rail">
          <RouterProvider navigate={jump}>
            <ol>
              {chapters.map((ch, c) => {
                const from = chapterStart(c) / total;
                const to = c + 1 < chapters.length ? chapterStart(c + 1) / total : 1;
                return (
                  <li key={ch.anchor}>
                    <Link
                      aria-current={c === activeChapter ? "location" : undefined}
                      aria-label={`${ch.number} ${ch.label}`}
                      className={cn("sj-rail-link")}
                      data-current={c === activeChapter ? "" : undefined}
                      href={`#${ch.anchor}`}
                      style={{ "--from": from, "--to": to } as React.CSSProperties}
                    >
                      <span className="sj-rail-n" dir="ltr">
                        {ch.number}
                      </span>
                      <span className="sj-rail-name">{ch.label}</span>
                      <span aria-hidden="true" className="sj-rail-bar">
                        <i />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </RouterProvider>
        </nav>
      </div>
    </div>
  );
}
