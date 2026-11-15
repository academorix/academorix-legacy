"use client";

/**
 * The stage: the square that stays on screen while the journey scrolls. It holds the Field (the
 * canvas of bars) and the interface pieces drawn over it, and moves both to the active step.
 *
 * The stage is decorative (`aria-hidden`): every step says the same in words in its card. Until
 * the canvas starts (on idle, after the page is up) and without JavaScript, the stage shows the
 * pieces of the first step over the quiet ground; the Field never blocks the first paint.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import type { IllustrationShape } from "@academorix/brand/illustrations";

import type { AiSceneKey } from "@/lib/marketing/content/schema/land/ai";

import { Field, readPalette } from "./field";
import { formationsFor, type PhotoGrid } from "./formations";
import { shapeFormation, swarm } from "./shapes";
import { Scenes } from "./scenes";

/** Bars on the stage: fewer on small screens. */
const COUNT = { small: 200, large: 320 };

function reduced(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Brightness samples of the match photo, for the frame that forms from bars. */
function samplePhoto(img: HTMLImageElement): PhotoGrid | null {
  const cols = 30;
  const rows = 20;
  const c = document.createElement("canvas");
  c.width = cols;
  c.height = rows;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g || !img.naturalWidth) return null;
  try {
    g.drawImage(img, 0, 0, cols, rows);
    const data = g.getImageData(0, 0, cols, rows).data;
    const lum = new Float32Array(cols * rows);
    for (let i = 0; i < cols * rows; i++)
      lum[i] =
        (0.2126 * data[i * 4]! + 0.7152 * data[i * 4 + 1]! + 0.0722 * data[i * 4 + 2]!) / 255;
    return { cols, rows, lum };
  } catch {
    return null;
  }
}

export function Stage({
  scene,
  text,
  credits,
  photoSrc,
  caption,
  intro,
  introKey,
  moving = true,
}: {
  scene: AiSceneKey;
  /**
   * The brand illustration the bars take the shape of when a case starts (the football, the
   * Sidekick mark …): data swarms in, locks into the shape, then becomes the case's picture.
   */
  intro?: readonly IllustrationShape[] | null;
  /** Changes when a new case starts (its index), which plays the intro again. */
  introKey?: number;
  /** False while the player is paused (Pause, hover, focus): the streams hold still. */
  moving?: boolean;
  /** The stage words by key, numbers already filled. */
  text: Readonly<Record<string, string>>;
  /** Sidekick credits a month per plan (Starter → Enterprise), for the credits picture. */
  credits: number[];
  photoSrc: string;
  /** The line under the square: chapter and step ("01 The data engine · 1.3 Removed before it leaves"). */
  caption: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<Field | null>(null);
  const photo = useRef<PhotoGrid | null>(null);
  const timers = useRef<number[]>([]);
  const lastIntro = useRef<number | undefined>(undefined);
  const [ready, setReady] = useState(false);
  /** The match photo loads only once the reader nears the vision chapter. */
  const [photoOn, setPhotoOn] = useState(false);
  // The match photo: asked for from the agents case on, never before.
  if (!photoOn && /^(agents|vision)/.test(scene)) setPhotoOn(true);
  const t = useMemo(() => (k: string) => text[k] ?? "", [text]);

  // Start the Field once the page is idle; follow size, theme, visibility and reduced motion.
  useEffect(() => {
    const el = root.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    let cancelled = false;
    const cleanups: (() => void)[] = [];

    const start = () => {
      if (cancelled) return;
      const size = el.clientWidth;
      let f: Field;
      try {
        f = new Field(cv, {
          count: size < 420 ? COUNT.small : COUNT.large,
          palette: readPalette(el),
          still: reduced(),
        });
      } catch {
        return; // no canvas: the pieces alone still tell the story
      }
      field.current = f;
      f.resize(size);
      setReady(true);

      const ro = new ResizeObserver(() => f.resize(el.clientWidth));
      ro.observe(el);
      cleanups.push(() => ro.disconnect());

      // Runs only while on screen and in a visible tab.
      let onScreen = true;
      const update = () => f.setVisible(onScreen && document.visibilityState === "visible");
      const io = new IntersectionObserver(([e]) => {
        onScreen = Boolean(e?.isIntersecting);
        update();
      });
      io.observe(el);
      cleanups.push(() => io.disconnect());

      const onVis = update;
      document.addEventListener("visibilitychange", onVis);
      cleanups.push(() => document.removeEventListener("visibilitychange", onVis));

      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      const onMotion = () => f.setStill(mq.matches);
      mq.addEventListener("change", onMotion);
      cleanups.push(() => mq.removeEventListener("change", onMotion));

      // The theme lives on <html> (next-themes, class strategy).
      const mo = new MutationObserver(() => f.setPalette(readPalette(el)));
      mo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "data-theme"],
      });
      cleanups.push(() => mo.disconnect());

      cleanups.push(() => f.destroy());
    };

    const hasIdle = typeof window.requestIdleCallback === "function";
    const idle = hasIdle
      ? window.requestIdleCallback(start, { timeout: 1500 })
      : globalThis.setTimeout(start, 400);
    return () => {
      cancelled = true;
      if (hasIdle) window.cancelIdleCallback(idle as number);
      else globalThis.clearTimeout(idle);
      for (const c of cleanups) c();
      field.current = null;
    };
  }, []);

  useEffect(() => {
    if (ready) field.current?.setFrozen(!moving);
  }, [moving, ready]);

  // Move the bars to the active step; a new case first swarms and takes the case's shape.
  useEffect(() => {
    const f = field.current;
    const el = root.current;
    if (!f || !ready || !el) return;
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
    const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    const steps = formationsFor(scene, { n: f.count, photo: photo.current, figures: { credits } });
    const still = reduced();
    const newCase = introKey !== lastIntro.current;
    lastIntro.current = introKey;
    if (still) {
      delete el.dataset.intro;
      f.show(steps[steps.length - 1]!);
      return;
    }
    let at = 0;
    if (newCase && intro?.length) {
      el.dataset.intro = "";
      f.show(swarm(f.count, (introKey ?? 0) + 5));
      later(650, () => f.show(shapeFormation(intro, f.count)));
      at = 2100;
      later(at, () => {
        delete el.dataset.intro;
      });
    }
    later(at, () => f.show(steps[0]!));
    if (steps.length > 1) later(at + 1150, () => f.show(steps[1]!));
    return () => {
      for (const id of timers.current) window.clearTimeout(id);
    };
  }, [scene, ready, credits, intro, introKey]);

  return (
    <div aria-hidden="true" className="aj-stage-box">
      <div ref={root} className="aj-stage" data-ready={ready ? "" : undefined} data-scene={scene}>
        <canvas ref={canvas} className="aj-canvas" />
        <Scenes
          photoSrc={photoOn ? photoSrc : ""}
          scene={scene}
          t={t}
          onPhoto={(img) => {
            photo.current ??= samplePhoto(img);
          }}
        />
      </div>
      <p className="aj-caption">{caption}</p>
    </div>
  );
}
