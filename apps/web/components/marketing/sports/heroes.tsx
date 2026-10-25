"use client";

import { cn } from "@heroui/styles";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import type { SportHeroSection, SportTheme } from "@/lib/marketing/content";
import { BELT_ORDER, formatSwimTime, sportCard } from "@/lib/marketing/sport-cards";

import { Badge } from "../badge";
import { CtaLink } from "../cta-link";
import { Display, Eyebrow } from "../display";
import { Pictogram } from "../pictogram";
import { MarkedTitle } from "../sections/shell";
import { SpeedBar } from "../speed-bar";
import { SportPattern } from "../sport-pattern";
import type { PictogramName } from "@academorix/brand/pictograms";
import { useTx } from "@/components/site/use-tx";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "square",
  strokeLinejoin: "miter",
} as const;

/** Loop helper: infinite repeat unless reduced motion (then the final state, still). */
function useLoop() {
  const reduce = useReducedMotion();
  return {
    reduce: Boolean(reduce),
    loop: (duration: number, delay = 0) =>
      reduce
        ? { duration: 0 }
        : { duration, delay, repeat: Infinity, ease: "easeInOut" as const, repeatDelay: 0.6 },
  };
}

/* ------------------------------------------------------------------ football */

function quad(t: number, p0: [number, number], p1: [number, number], p2: [number, number]) {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
    u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
  ] as const;
}

function PitchDiagonal() {
  const tx = useTx();
  const { reduce, loop } = useLoop();
  const p0: [number, number] = [40, 300];
  const p1: [number, number] = [220, -40];
  const p2: [number, number] = [400, 170];
  const pts = Array.from({ length: 24 }, (_, i) => quad(i / 23, p0, p1, p2));
  const formation = [
    [70, 170],
    [130, 90],
    [130, 150],
    [130, 210],
    [130, 270],
    [220, 120],
    [220, 190],
    [220, 250],
    [310, 100],
    [320, 180],
    [300, 260],
  ];
  return (
    <div aria-hidden className="relative mx-auto aspect-[4/3] w-full max-w-[520px]">
      <div className="absolute inset-0 overflow-hidden rounded-[6px]">
        <SportPattern
          className="absolute inset-[-20%] size-[140%] rotate-[-12deg] text-(--sport-tint) opacity-60"
          kind="pitch"
        />
      </div>
      <svg className="absolute inset-0 size-full" viewBox="0 0 440 330">
        {formation.map(([x, y], i) => (
          <motion.rect
            key={i}
            animate={{ opacity: 1, scale: 1 }}
            className="fill-chalk"
            height={10}
            initial={reduce ? false : { opacity: 0, scale: 0.4 }}
            transform={"skewX(-12)"}
            transition={{ delay: reduce ? 0 : 0.2 + i * 0.04 }}
            width={10}
            x={x! + y! * 0.21 - 5}
            y={y! - 5}
          />
        ))}
        <path
          d={`M${p0[0]} ${p0[1]} Q${p1[0]} ${p1[1]} ${p2[0]} ${p2[1]}`}
          {...STROKE}
          className="text-chalk/40"
          strokeDasharray="4 8"
          strokeWidth={2}
        />
        <motion.path
          animate={{ pathLength: 1 }}
          d={`M${p0[0]} ${p0[1]} Q${p1[0]} ${p1[1]} ${p2[0]} ${p2[1]}`}
          {...STROKE}
          className="text-volt"
          initial={{ pathLength: reduce ? 1 : 0 }}
          strokeWidth={3}
          transition={loop(2.2)}
        />
        <motion.circle
          animate={{ cx: pts.map((p) => p[0]), cy: pts.map((p) => p[1]) }}
          className="fill-chalk stroke-ink"
          cx={p2[0]}
          cy={p2[1]}
          initial={false}
          r={9}
          strokeWidth={2}
          transition={{ ...loop(2.2), ease: "linear" }}
        />
      </svg>
      <span className="type-label absolute start-3 bottom-3 rounded-full bg-night/80 px-2 py-1 text-[10px] text-chalk">
        {tx("4-3-3 · U12 Squad")}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ swimming */

function LaneRipple() {
  const tx = useTx();
  const { reduce, loop } = useLoop();
  const card = sportCard("swimming");
  const head =
    card.layout === "lane"
      ? card.headline
      : { event: "50m Freestyle", time: 31.42, improvement: 1.18 };
  return (
    <div
      aria-hidden
      className="relative mx-auto flex aspect-square w-full max-w-[460px] items-center justify-center"
    >
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          animate={
            reduce
              ? { opacity: 0.35, scale: 0.6 + i * 0.2 }
              : { opacity: [0.5, 0], scale: [0.3, 1.1] }
          }
          className="absolute size-full rounded-full border-2 border-(--sport-tint)"
          initial={false}
          transition={
            reduce
              ? { duration: 0 }
              : { duration: 3.6, delay: i * 1.2, repeat: Infinity, ease: "easeOut" }
          }
        />
      ))}
      <div className="relative flex flex-col items-center gap-2 text-center">
        <span className="type-label text-[11px] text-chalk/70">
          {tx("{event} · Personal best", { event: tx(head.event) })}
        </span>
        <span className="font-display text-[clamp(88px,20vw,160px)] leading-[0.8] font-black text-chalk italic tabular-nums">
          {formatSwimTime(head.time)}
        </span>
        <span className="rounded-full bg-(--sport-tint) px-3 py-1 text-sm font-semibold text-ink tabular-nums">
          {tx("{seconds}s on last PB", { seconds: `\u2066−${head.improvement.toFixed(2)}\u2069` })}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ tennis */

function CourtPerspective() {
  const tx = useTx();
  const { reduce } = useLoop();
  const ladder = [
    { rank: 1, name: tx("Rami"), rating: 81 },
    { rank: 2, name: tx("Noor"), rating: 78 },
    { rank: 3, name: tx("Yousef"), rating: 72, you: true },
    { rank: 4, name: tx("Dana"), rating: 70 },
    { rank: 5, name: tx("Ali"), rating: 67 },
  ];
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[520px]">
      <div className="relative h-[220px] [perspective:700px]">
        <div className="absolute inset-x-0 top-0 h-[260px] origin-top [transform:rotateX(52deg)]">
          <SportPattern
            className="size-full text-(--sport-tint)"
            kind="tennisCourt"
            strokeWidth={3}
          />
          <motion.span
            animate={
              reduce
                ? { left: "70%", top: "40%" }
                : { left: ["18%", "78%", "22%"], top: ["70%", "20%", "70%"] }
            }
            className="absolute size-4 -translate-1/2 rounded-full bg-volt shadow-[0_0_0_2px_var(--ink)]"
            initial={false}
            transition={
              reduce ? { duration: 0 } : { duration: 2.6, repeat: Infinity, ease: "easeInOut" }
            }
          />
        </div>
      </div>
      <ol className="relative -mt-10 ms-auto flex w-full max-w-[300px] flex-col gap-1 rounded-[6px] bg-surface/95 p-3 shadow-(--overlay-shadow)">
        <li className="type-label mb-1 px-2 text-[10px] text-muted">
          {tx("Autumn ladder · Performance group")}
        </li>
        {ladder.map((p) => (
          <li
            key={p.rank}
            className={cn(
              "grid grid-cols-[28px_1fr_32px] items-center rounded-(--radius) px-2 py-1.5 text-sm",
              p.you && "bg-(--sport-tint) font-semibold text-ink",
            )}
          >
            <span className="tabular-nums">#{p.rank}</span>
            <span>{p.name}</span>
            <span className="text-end tabular-nums">{p.rating}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ basketball */

function KeyArc() {
  const { reduce } = useLoop();
  const card = sportCard("basketball");
  const line = card.layout === "statLine" ? card.line : [];
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[520px]">
      <svg className="w-full text-(--sport-tint)" viewBox="0 0 440 300">
        <path {...STROKE} d="M440 60H300v180h140" strokeWidth={4} />
        <path {...STROKE} d="M300 110a40 40 0 0 0 0 80" strokeWidth={4} />
        <path {...STROKE} d="M440 20H330a150 130 0 0 0 0 260h110" strokeWidth={4} />
        <circle {...STROKE} cx={410} cy={150} r={10} strokeWidth={3} />
        <path {...STROKE} d="M420 150h20" strokeWidth={3} />
        <motion.g
          animate={reduce ? { y: 0 } : { y: [0, 140, 0] }}
          initial={false}
          transition={
            reduce ? { duration: 0 } : { duration: 1.1, repeat: Infinity, ease: [0.33, 0, 0.67, 1] }
          }
        >
          <circle className="fill-chalk" cx={170} cy={110} r={22} />
          <path {...STROKE} className="text-ink" d="M148 110h44M170 88v44" strokeWidth={2.5} />
        </motion.g>
        <path {...STROKE} className="text-chalk/30" d="M120 276h100" strokeWidth={3} />
      </svg>
      <dl className="mt-2 grid grid-cols-4 gap-2">
        {line.map((l) => (
          <div
            key={l.abbr}
            className="flex flex-col-reverse rounded-[6px] bg-chalk/10 p-3 text-center"
          >
            <dt className="type-label text-[10px] text-chalk/70">{l.abbr}</dt>
            <dd className="font-display text-[36px] leading-none font-black text-chalk italic tabular-nums">
              {l.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ martial arts */

function MatGrid() {
  const tx = useTx();
  const { reduce } = useLoop();
  const current = 3; // Green
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[520px]">
      <div className="relative aspect-[2/1] overflow-hidden rounded-[6px]">
        <SportPattern className="absolute inset-0 size-full text-(--sport-tint)" kind="mat" />
        <div className="absolute inset-0 flex items-center justify-center">
          <Pictogram className="text-chalk" name="sport-martial-arts" size={96} />
        </div>
      </div>
      <ol className="mt-4 grid grid-cols-8 gap-1.5">
        {BELT_ORDER.map((b, i) => (
          <li key={b.name} className="flex flex-col items-center gap-1.5">
            <span
              className={cn(
                "relative h-4 w-full overflow-hidden rounded-[2px]",
                i === current && "ring-2 ring-volt ring-offset-2 ring-offset-night",
                i > current && "opacity-35",
              )}
              style={{ background: b.color }}
            >
              {i === current ? (
                <span className="absolute inset-y-0 end-0 flex items-center gap-0.5 bg-ink px-1">
                  {[0, 1, 2].map((s) => (
                    <motion.span
                      key={s}
                      animate={{ opacity: s < 2 ? 1 : 0.25 }}
                      className="h-2.5 w-1 bg-chalk"
                      initial={reduce ? false : { opacity: 0.25 }}
                      transition={{ delay: reduce ? 0 : 0.6 + s * 0.35 }}
                    />
                  ))}
                </span>
              ) : null}
            </span>
            <span
              className={cn(
                "text-[10px]",
                i === current ? "font-semibold text-chalk" : "text-chalk/60",
              )}
            >
              {tx(b.name)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ gymnastics */

function Apparatus() {
  const tx = useTx();
  const { reduce } = useLoop();
  const level = 4;
  const items: { label: string; d: string }[] = [
    { label: "Beam", d: "M10 40h100M30 40v30M90 40v30M20 70h20M80 70h20" },
    { label: "Bars", d: "M25 10v60M95 25v45M15 10h20M85 25h20M15 70h20M85 70h20M25 10h70" },
    { label: "Vault", d: "M20 30h80l-10 12H30zM45 42l-10 28M75 42l10 28M25 70h20M75 70h20" },
    { label: "Rings", d: "M40 0v34M80 0v34M20 0h80" },
  ];
  return (
    <div
      aria-hidden
      className="relative mx-auto grid w-full max-w-[520px] grid-cols-[1fr_auto] gap-6"
    >
      <div className="grid grid-cols-2 gap-3">
        {items.map((it) => (
          <div key={it.label} className="flex flex-col gap-2 rounded-[6px] bg-chalk/[0.06] p-3">
            <svg className="h-20 w-full text-(--sport-tint)" viewBox="0 0 120 80">
              <path {...STROKE} d={it.d} strokeWidth={3} />
              {it.label === "Rings" ? (
                <>
                  <circle {...STROKE} cx={40} cy={44} r={10} strokeWidth={3} />
                  <circle {...STROKE} cx={80} cy={44} r={10} strokeWidth={3} />
                </>
              ) : null}
            </svg>
            <span className="type-label text-[10px] text-chalk/70">{tx(it.label)}</span>
          </div>
        ))}
      </div>
      <ol className="flex flex-col-reverse gap-1">
        {Array.from({ length: 10 }, (_, i) => (
          <li key={i} className="flex items-center gap-2">
            <motion.span
              animate={{ opacity: i < level ? 1 : 0.2 }}
              className={cn("h-5 w-10 rounded-[2px]", i < level ? "bg-(--sport-tint)" : "bg-chalk")}
              initial={reduce ? false : { opacity: 0.2 }}
              transition={{ delay: reduce ? 0 : 0.3 + i * 0.18 }}
            />
            <span
              className={cn(
                "text-[11px] tabular-nums",
                i === level - 1 ? "font-semibold text-chalk" : "text-chalk/50",
              )}
            >
              L{i + 1}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ athletics */

function TrackCurve() {
  const tx = useTx();
  const { reduce, loop } = useLoop();
  const card = sportCard("athletics");
  const events = card.layout === "pbBoard" ? card.events : [];
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[520px]">
      <svg className="w-full text-(--sport-tint)" viewBox="0 0 440 200">
        {[0, 18, 36, 54].map((o) => (
          <path
            key={o}
            {...STROKE}
            d={`M0 ${40 + o}H260a${80 - o / 2} ${80 - o / 2} 0 0 1 0 ${160 - o}`}
            strokeWidth={3}
            opacity={1 - o / 90}
          />
        ))}
        <motion.path
          animate={{ pathLength: 1 }}
          {...STROKE}
          className="text-volt"
          d="M0 49H260a75 75 0 0 1 0 150"
          initial={{ pathLength: reduce ? 1 : 0 }}
          strokeWidth={4}
          transition={loop(1.6)}
        />
      </svg>
      <div className="-mt-6 rounded-[6px] bg-ink p-3 font-mono text-chalk shadow-[0_0_0_1px_oklch(0.34_0.006_125)]">
        <p className="type-label mb-2 text-[10px] text-(--sport-tint)">
          {tx("PB board · outdoor season")}
        </p>
        <table className="w-full text-[13px]">
          <tbody>
            {events.map((e) => (
              <tr key={e.event} className="border-t border-chalk/10">
                <td className="py-1">{tx(e.event)}</td>
                <td className="py-1 text-end font-bold tabular-nums">{e.pb}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const ARTS: Record<SportTheme["heroVariant"], () => ReactNode> = {
  pitchDiagonal: PitchDiagonal,
  laneRipple: LaneRipple,
  courtPerspective: CourtPerspective,
  keyArc: KeyArc,
  matGrid: MatGrid,
  apparatus: Apparatus,
  trackCurve: TrackCurve,
};

/** Layout per variant: which side the art sits and how the motif fills the background. */
const LAYOUT: Record<SportTheme["heroVariant"], { grid: string; bg: string }> = {
  pitchDiagonal: {
    grid: "lg:grid-cols-[1.1fr_1fr]",
    bg: "rotate-[-12deg] scale-125 opacity-[0.08]",
  },
  laneRipple: { grid: "lg:grid-cols-[1fr_1fr]", bg: "opacity-[0.12]" },
  courtPerspective: { grid: "lg:grid-cols-[1fr_1.1fr]", bg: "opacity-0" },
  keyArc: { grid: "lg:grid-cols-[1.1fr_1fr]", bg: "opacity-[0.05]" },
  matGrid: { grid: "lg:grid-cols-[1fr_1fr]", bg: "opacity-[0.08]" },
  apparatus: { grid: "lg:grid-cols-[1fr_1fr]", bg: "opacity-[0.06]" },
  trackCurve: { grid: "lg:grid-cols-[1fr_1.1fr]", bg: "opacity-[0.06]" },
};

/**
 * A sport page hero: the same copy slots, a different composition per sport (theme
 * `heroVariant`), the sport's motif behind it, and its tint on illustration only. The one
 * volt action is Book a demo.
 */
export function SportHeroView({
  section,
  theme,
  pictogram,
  roadmap,
  plannedLabel,
}: {
  section: SportHeroSection;
  theme: SportTheme;
  pictogram: PictogramName;
  roadmap: boolean;
  /** Badge on a roadmap sport (`siteSettings.labels.sports.plannedCard`). */
  plannedLabel: string;
}) {
  const Art = ARTS[theme.heroVariant];
  const layout = LAYOUT[theme.heroVariant];
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="dark relative overflow-hidden bg-background px-4 pt-12 pb-16 text-foreground sm:px-6 md:pt-16 md:pb-20 lg:px-10"
      id={id}
    >
      <SportPattern
        className={cn("absolute inset-0 size-full text-(--sport-tint)", layout.bg)}
        kind={theme.motif}
      />
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-(--sport-tint)" />
      <div className={cn("relative mx-auto grid max-w-7xl items-center gap-10", layout.grid)}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-(--radius) bg-(--sport-tint) text-ink">
              <Pictogram name={pictogram} size={24} />
            </span>
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {roadmap ? <Badge>{plannedLabel}</Badge> : null}
          </div>
          <div className="flex gap-4 sm:gap-6">
            <SpeedBar className="w-3 sm:w-5" />
            <Display as="h1" id={`${id}-heading`} size="xl">
              <MarkedTitle mark={section.titleMark} title={section.title} />
            </Display>
          </div>
          <p className="type-body-lg max-w-[58ch] text-muted">{section.body}</p>
          <div className="flex flex-wrap gap-3">
            {section.ctas.map((c) => (
              <CtaLink key={c.label} href={c.href} size="lg" variant={c.variant ?? "primary"}>
                {c.label}
              </CtaLink>
            ))}
          </div>
          <ul className="flex flex-wrap gap-2">
            {section.bullets.map((b) => (
              <li
                key={b}
                className="rounded-full border border-separator px-3 py-1 text-sm text-muted"
              >
                {b}
              </li>
            ))}
          </ul>
        </div>
        <Art />
      </div>
    </section>
  );
}
