"use client";

import { cn } from "@heroui/styles";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { BrandIllustration } from "@/components/site/spot-illustration";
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
import { sport } from "@academorix/domain";

/** Entrance helper: the final state at once under reduced motion. */
function useReduce() {
  return Boolean(useReducedMotion());
}

/**
 * The picture of a sport hero: the sport's object and the place it is played, both from the
 * brand's illustration set through `sport(key).illustration` (never drawn here; rule in
 * docs/standards/ui.md, "Illustrations"). They keep the brand lime; the sport's tint stays on
 * the page chrome and the product snippet under them.
 */
function SportArt({ sportKey, children }: { sportKey: string; children?: ReactNode }) {
  const { sport: object, surface } = sport(sportKey).illustration;
  const panel = "rounded-[6px] bg-(--illustration-panel)";
  return (
    <div aria-hidden className="relative mx-auto flex w-full max-w-[520px] flex-col gap-4">
      {surface ? (
        <div className="grid grid-cols-[2fr_1fr] items-end gap-3">
          <BrandIllustration className={panel} name={object} />
          <BrandIllustration className={panel} name={surface} />
        </div>
      ) : (
        <BrandIllustration className={cn(panel, "mx-auto max-w-[360px]")} name={object} />
      )}
      {children}
    </div>
  );
}

/* Product snippets under the picture: the sport's own card data, not drawings. */

function PersonalBest() {
  const card = sportCard("swimming");
  const head =
    card.layout === "lane"
      ? card.headline
      : { event: "50m Freestyle", time: 31.42, improvement: 1.18 };
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1">
        <span className="type-label text-[11px] text-chalk/70">{head.event} · Personal best</span>
        <span className="font-display text-[clamp(56px,10vw,96px)] leading-[0.8] font-black text-chalk italic tabular-nums">
          {formatSwimTime(head.time)}
        </span>
      </div>
      <span className="rounded-full bg-(--sport-tint) px-3 py-1 text-sm font-semibold text-ink tabular-nums">
        −{head.improvement.toFixed(2)}s on last PB
      </span>
    </div>
  );
}

function Ladder() {
  const ladder = [
    { rank: 1, name: "Rami", rating: 81 },
    { rank: 2, name: "Noor", rating: 78 },
    { rank: 3, name: "Yousef", rating: 72, you: true },
    { rank: 4, name: "Dana", rating: 70 },
    { rank: 5, name: "Ali", rating: 67 },
  ];
  return (
    <ol className="ms-auto flex w-full max-w-[300px] flex-col gap-1 rounded-[6px] bg-surface/95 p-3 shadow-(--overlay-shadow)">
      <li className="type-label mb-1 px-2 text-[10px] text-muted">
        Autumn ladder · Performance group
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
  );
}

function StatLine() {
  const card = sportCard("basketball");
  const line = card.layout === "statLine" ? card.line : [];
  return (
    <dl className="grid grid-cols-4 gap-2">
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
  );
}

function BeltLadder() {
  const reduce = useReduce();
  const current = 3; // Green
  return (
    <ol className="grid grid-cols-8 gap-1.5">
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
            {b.name}
          </span>
        </li>
      ))}
    </ol>
  );
}

function LevelLadder() {
  const reduce = useReduce();
  const level = 4;
  return (
    <ol className="grid grid-cols-10 gap-1">
      {Array.from({ length: 10 }, (_, i) => (
        <li key={i} className="flex flex-col items-center gap-1">
          <motion.span
            animate={{ opacity: i < level ? 1 : 0.2 }}
            className={cn("h-5 w-full rounded-[2px]", i < level ? "bg-(--sport-tint)" : "bg-chalk")}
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
  );
}

function PbBoard() {
  const card = sportCard("athletics");
  const events = card.layout === "pbBoard" ? card.events : [];
  return (
    <div className="rounded-[6px] bg-ink p-3 font-mono text-chalk shadow-[0_0_0_1px_oklch(0.34_0.006_125)]">
      <p className="type-label mb-2 text-[10px] text-(--sport-tint)">PB board · outdoor season</p>
      <table className="w-full text-[13px]">
        <tbody>
          {events.map((e) => (
            <tr key={e.event} className="border-t border-chalk/10">
              <td className="py-1">{e.event}</td>
              <td className="py-1 text-end font-bold tabular-nums">{e.pb}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The product snippet a hero variant shows under the picture (none for the pitch). */
const SNIPPETS: Record<SportTheme["heroVariant"], (() => ReactNode) | null> = {
  pitchDiagonal: null,
  laneRipple: PersonalBest,
  courtPerspective: Ladder,
  keyArc: StatLine,
  matGrid: BeltLadder,
  apparatus: LevelLadder,
  trackCurve: PbBoard,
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
 * A sport page hero: the same copy slots, the sport's two brand illustrations with a product
 * snippet per sport (theme `heroVariant`), and the sport's motif behind it in its tint. The
 * one volt action is Book a demo.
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
  const Snippet = SNIPPETS[theme.heroVariant];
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
        <SportArt sportKey={section.sport}>{Snippet ? <Snippet /> : null}</SportArt>
      </div>
    </section>
  );
}
