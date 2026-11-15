"use client";

import { Pause, Play } from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import type { ProductShot, StudioPlayback } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { BrowserFrame } from "../../kit/frames";
import { HeroBoard } from "./pitch";

/** One pass of the drill: three steps of four seconds (the keyframes in coach-studio.css). */
const LENGTH = 12_000;
const STEP = 4_000;
/** Under reduced motion the board stands still in step 2. */
const STILL = 5_000;

/**
 * The hero's editor (client island): the editor picture in a browser frame with the board drawn on
 * top, playing "Press in pairs" in three steps over 12 s. Step chips jump to a step, the scrubber
 * moves through the drill, Pause / Play stops and starts it. It also stops while the pointer is over
 * it, while focus is inside it and while it is off screen; under reduced motion it stands still at
 * step 2 (CSS does the same before this script runs). Motion is transform only (the players' `<g>`
 * and the progress bar), driven by CSS keyframes that this script seeks and pauses.
 */
export function ShowcasePlayer({
  editor,
  playback,
  caption,
}: {
  editor: ProductShot;
  playback: StudioPlayback;
  caption?: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [away, setAway] = useState(false);
  const [still, setStill] = useState(false);
  const [time, setTime] = useState(0);

  const anims = useCallback(() => root.current?.getAnimations({ subtree: true }) ?? [], []);
  const seek = useCallback(
    (ms: number) => {
      for (const a of anims()) a.currentTime = ms;
      setTime(ms);
    },
    [anims],
  );

  // Reduced motion: stand still at step 2.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      setStill(mq.matches);
      if (mq.matches) seek(STILL);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [seek]);

  // Off screen: stop.
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setAway(!e?.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const running = !paused && !hover && !focus && !away && !still;
  useEffect(() => {
    for (const a of anims()) {
      if (running) a.play();
      else a.pause();
    }
    if (!running) return;
    const id = window.setInterval(() => {
      const t = Number(anims()[0]?.currentTime ?? 0) % LENGTH;
      setTime(t);
    }, 120);
    return () => window.clearInterval(id);
  }, [running, anims]);

  const step = Math.min(2, Math.floor(time / STEP));
  const sanity = editor.image?.asset ? urlFor(editor.image).url() : null;
  const toggle = playback.pauseLabel && playback.playLabel;

  /** The playback controls: drawn in the editor's timeline on a wide screen ("in"), under the frame otherwise ("out"); only one shows. */
  const controls = (where: "in" | "out") => (
    <div aria-label={playback.label} className={cn("cx-tl", where)} role="group">
      <span aria-hidden="true" className="cx-playb">
        {running ? <Pause /> : <Play />}
      </span>
      <span className="cx-steps">
        {playback.steps.map((s, i) => (
          <button
            key={s}
            aria-pressed={step === i}
            className="cx-step hover:not-aria-pressed:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => {
              setPaused(true);
              seek(i * STEP);
            }}
            type="button"
          >
            {s}
          </button>
        ))}
      </span>
      <span className="cx-track">
        <span aria-hidden="true" className="cx-fill cx-an" data-m="fill" />
        <span aria-hidden="true" className="cx-tick" data-at="1" />
        <span aria-hidden="true" className="cx-tick" data-at="2" />
        <input
          aria-label={playback.scrubLabel}
          aria-valuetext={`${(time / 1000).toFixed(1)} / ${playback.length}`}
          className="cx-scrub"
          max={LENGTH}
          min={0}
          onChange={(e) => {
            setPaused(true);
            seek(Number(e.currentTarget.value));
          }}
          step={100}
          type="range"
          value={Math.round(time / 100) * 100}
        />
      </span>
      <span className="cx-len">{playback.length}</span>
    </div>
  );

  return (
    <div ref={root} className="cx-hero" data-still={still || undefined}>
      {/* The figure stops the board while the pointer or focus is on it; the Pause / Play
          button sits outside it, so pressing Play never pauses again. */}
      <figure
        className="cx-figure"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
        }}
        onFocus={() => setFocus(true)}
        onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
        onPointerLeave={() => setHover(false)}
      >
        <BrowserFrame theme="dark" url={editor.url}>
          <Image
            alt={editor.image?.alt || editor.alt}
            height={editor.height}
            loader={sanity ? sanityLoader : undefined}
            priority
            sizes="(max-width: 1279px) 92vw, 1200px"
            src={sanity ?? editor.src}
            width={editor.width}
          />
          <HeroBoard className="cx-onboard" pill={playback.pill} />
          {controls("in")}
        </BrowserFrame>
        {controls("out")}
      </figure>
      <div className="cx-capr">
        {caption}
        {toggle ? (
          <button
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cx-pausebtn")}
            onClick={() => setPaused((p) => !p)}
            type="button"
          >
            {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
            {paused ? playback.playLabel : playback.pauseLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}
