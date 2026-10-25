"use client";

import type { Tier } from "@academorix/domain";
import { ArrowDown, ArrowUp } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import {
  TIER_LABEL,
  formatSwimTime,
  type BeltCard,
  type LadderCard,
  type LaneCard,
  type LevelCard,
  type PbBoardCard,
  type RatingCard,
  type SportCard,
  type Stat,
  type StatLineCard,
} from "@/lib/marketing/sport-cards";

import { Pictogram } from "./pictogram";
import { SportPattern } from "./sport-pattern";
import { useTx } from "@/components/site/use-tx";

/**
 * Tier frames from the brand palette (no new colours): bronze = amber-deep, silver = chalk,
 * gold = amber, elite = volt. The frame is the card's 2px border and tier chip.
 */
const TIER_FRAME: Record<Tier, { frame: string; chip: string }> = {
  bronze: { frame: "var(--amber-deep)", chip: "bg-(--amber-deep) text-chalk" },
  silver: { frame: "var(--chalk)", chip: "bg-chalk text-ink" },
  gold: { frame: "var(--amber)", chip: "bg-amber text-ink" },
  diamond: { frame: "var(--volt)", chip: "bg-volt text-ink" },
};

function TierChip({ tier }: { tier: Tier }) {
  const tx = useTx();
  return (
    <span
      className={cn(
        "type-label rounded-full px-2 py-0.5 text-[10px] leading-4",
        TIER_FRAME[tier].chip,
      )}
    >
      {tx(TIER_LABEL[tier])}
    </span>
  );
}

const numeral = "font-display font-black italic leading-[0.8] tabular-nums";

function StatGrid({ stats, cols = 3 }: { stats: Stat[]; cols?: 2 | 3 }) {
  const tx = useTx();
  return (
    <dl className={cn("grid gap-x-4 gap-y-2", cols === 3 ? "grid-cols-3" : "grid-cols-2")}>
      {stats.map((s) => (
        <div key={s.key} className="flex items-baseline gap-1.5">
          <dd className="type-data text-[18px] font-bold text-chalk">{s.value}</dd>
          <dt className="type-label text-[10px] text-chalk/70" title={tx(s.label)}>
            {s.abbr}
          </dt>
        </div>
      ))}
    </dl>
  );
}

function Bars({ stats }: { stats: Stat[] }) {
  const tx = useTx();
  return (
    <div className="flex flex-col gap-1.5">
      {stats.map((s) => (
        <div key={s.key} className="grid grid-cols-[76px_1fr_24px] items-center gap-2 text-[11px]">
          <span className="truncate text-chalk/80">{tx(s.label)}</span>
          <span className="h-1.5 overflow-hidden rounded-[2px] bg-chalk/15">
            <span
              className="block h-full bg-(--sport-tint,var(--volt))"
              style={{ width: `${s.value}%` }}
            />
          </span>
          <span className="text-end font-semibold tabular-nums">{s.value}</span>
        </div>
      ))}
    </div>
  );
}

function Rating({ c }: { c: RatingCard }) {
  const tx = useTx();
  return (
    <>
      <div className="flex items-end gap-3">
        <span className={cn(numeral, "text-[88px]")}>{c.overall}</span>
        <span className="mb-1.5 flex flex-col gap-1">
          <span className="type-label text-[11px] text-chalk/70">{tx(c.position)}</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-success">
            <ArrowUp aria-hidden className="size-3" />
            <span className="text-chalk">
              {tx("{delta} since last", {
                delta: `\u2066+${c.delta}\u2069` /* LTR isolate: "+3" stays "+3" in RTL */,
              })}
            </span>
          </span>
        </span>
      </div>
      <div className="h-px bg-chalk/15" />
      <StatGrid stats={c.stats} cols={c.stats.length > 4 ? 3 : 2} />
    </>
  );
}

function Lane({ c }: { c: LaneCard }) {
  const tx = useTx();
  return (
    <>
      <div>
        <p className="type-label text-[10px] text-chalk/70">
          {tx("{event} · PB", { event: tx(c.headline.event) })}
        </p>
        <p className={cn(numeral, "text-[72px]")}>{formatSwimTime(c.headline.time)}</p>
        <p className="mt-1 inline-flex items-center gap-1 text-[12px] font-semibold">
          <ArrowDown aria-hidden className="size-3.5 text-success" />
          {tx("{seconds}s faster than last PB", { seconds: c.headline.improvement.toFixed(2) })}
        </p>
      </div>
      <table className="w-full text-[11px]">
        <caption className="sr-only">{tx("Personal bests per stroke")}</caption>
        <thead>
          <tr className="text-chalk/60">
            <th className="py-1 text-start font-medium">{tx("Event")}</th>
            <th className="py-1 text-end font-medium">{tx("PB")}</th>
            <th className="py-1 text-end font-medium">{tx("Change")}</th>
          </tr>
        </thead>
        <tbody>
          {c.pbs.map((p) => {
            const d = p.previous - p.time;
            return (
              <tr key={p.event} className="border-t border-chalk/10">
                <td className="py-1">{tx(p.event)}</td>
                <td className="py-1 text-end font-semibold tabular-nums">
                  {formatSwimTime(p.time)}
                </td>
                <td className="py-1 text-end tabular-nums text-chalk/80">
                  {d > 0 ? `−${d.toFixed(2)}` : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="flex justify-between text-[11px] text-chalk/70">
        <span>{tx("Lane {n}", { n: c.lane })}</span>
        <span className="tabular-nums">{tx("{n} points", { n: c.points })}</span>
      </p>
    </>
  );
}

function Ladder({ c }: { c: LadderCard }) {
  const tx = useTx();
  return (
    <>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="type-label text-[10px] text-chalk/70">{tx("Ladder rank")}</p>
          <p className={cn(numeral, "text-[80px]")}>
            #{c.rank}
            <span className="ms-1 text-[22px] text-chalk/60 not-italic">/ {c.of}</span>
          </p>
        </div>
        <div className="mb-1 text-end">
          <p className={cn(numeral, "text-[40px]")}>{c.rating}</p>
          <p className="type-label text-[10px] text-chalk/70">{tx("Rating")}</p>
        </div>
      </div>
      <Bars stats={c.stats} />
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-chalk/70">{tx("Recent form")}</span>
        <span className="flex gap-1">
          {c.recent.map((r, i) => (
            <span
              key={i}
              className={cn(
                "flex size-5 items-center justify-center rounded-[3px] text-[10px] font-bold",
                r === "W" ? "bg-(--sport-tint,var(--volt)) text-ink" : "bg-chalk/15 text-chalk",
              )}
            >
              <span className="sr-only">{r === "W" ? tx("Won") : tx("Lost")}</span>
              <span aria-hidden>{r}</span>
            </span>
          ))}
        </span>
      </div>
    </>
  );
}

function StatLine({ c }: { c: StatLineCard }) {
  const tx = useTx();
  return (
    <>
      <div className="flex items-end gap-3">
        <span className={cn(numeral, "text-[80px]")}>{c.overall}</span>
        <span className="type-label mb-2 text-[11px] text-chalk/70">
          {tx("{position} · Overall", { position: tx(c.position) })}
        </span>
      </div>
      <dl className="grid grid-cols-4 gap-1 rounded-[4px] bg-chalk/10 p-2 text-center">
        {c.line.map((l) => (
          <div key={l.abbr} className="flex flex-col-reverse">
            <dt className="type-label text-[9px] text-chalk/70" title={tx(l.label)}>
              {l.abbr}
            </dt>
            <dd className="text-[17px] font-bold tabular-nums">{l.value}</dd>
          </div>
        ))}
      </dl>
      <Bars stats={c.skills} />
    </>
  );
}

function Belt({ c }: { c: BeltCard }) {
  const tx = useTx();
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="type-label text-[10px] text-chalk/70">{tx("Current belt")}</p>
        <p className={cn(numeral, "text-[48px] uppercase")}>{tx(c.belt)}</p>
        <div
          className="relative flex h-7 items-center overflow-hidden rounded-[3px]"
          style={{ background: c.beltColor }}
        >
          <span className="ms-auto flex h-full items-center gap-1 bg-ink px-2">
            {Array.from({ length: c.maxStripes }, (_, i) => (
              <span
                key={i}
                className={cn(
                  "h-4 w-1.5 rounded-[1px]",
                  i < c.stripes ? "bg-chalk" : "bg-chalk/20",
                )}
              />
            ))}
          </span>
        </div>
        <p className="text-[11px] text-chalk/80">
          {tx("{n} of {max} stripes · next grading {date}", {
            n: c.stripes,
            max: c.maxStripes,
            date: tx(c.nextGrading),
          })}
        </p>
      </div>
      <Bars stats={c.techniques} />
      <div>
        <div className="mb-1 flex justify-between text-[11px]">
          <span className="text-chalk/70">{tx("Techniques passed")}</span>
          <span className="font-semibold tabular-nums">
            {c.passed} / {c.total}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-[2px] bg-chalk/15">
          <span
            className="block h-full bg-volt"
            style={{ width: `${(c.passed / c.total) * 100}%` }}
          />
        </div>
      </div>
    </>
  );
}

function Level({ c }: { c: LevelCard }) {
  const tx = useTx();
  return (
    <>
      <div className="flex items-end gap-3">
        <span className={cn(numeral, "text-[88px]")}>{c.level}</span>
        <span className="type-label mb-2 text-[11px] text-chalk/70">
          {tx("Level · of {n}", { n: c.of })}
        </span>
      </div>
      <div className="flex gap-1" aria-hidden>
        {Array.from({ length: c.of }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-1.5 flex-1 rounded-[1px]",
              i < c.level ? "bg-(--sport-tint,var(--volt))" : "bg-chalk/15",
            )}
          />
        ))}
      </div>
      <ul className="flex flex-col gap-2 text-[11px]">
        {c.apparatus.map((a) => (
          <li key={a.label} className="grid grid-cols-[56px_1fr_36px] items-center gap-2">
            <span className="text-chalk/80">{tx(a.label)}</span>
            <span className="flex gap-0.5" aria-hidden>
              {Array.from({ length: a.total }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    "h-2 flex-1 rounded-[1px]",
                    i < a.passed ? "bg-chalk" : "bg-chalk/15",
                  )}
                />
              ))}
            </span>
            <span className="text-end font-semibold tabular-nums">
              {a.passed}/{a.total}
              <span className="sr-only"> {tx("skills passed")}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function PbBoard({ c }: { c: PbBoardCard }) {
  const tx = useTx();
  return (
    <>
      <div>
        <p className="type-label text-[10px] text-chalk/70">{tx("Best event")}</p>
        <p className={cn(numeral, "text-[56px]")}>{tx(c.best)}</p>
      </div>
      <table className="w-full text-[11px]">
        <caption className="sr-only">{tx("Personal and season bests")}</caption>
        <thead>
          <tr className="text-chalk/60">
            <th className="py-1 text-start font-medium">{tx("Event")}</th>
            <th className="py-1 text-end font-medium">{tx("PB")}</th>
            <th className="py-1 text-end font-medium">{tx("Season")}</th>
          </tr>
        </thead>
        <tbody>
          {c.events.map((e) => (
            <tr key={e.event} className="border-t border-chalk/10">
              <td className="py-1.5">{tx(e.event)}</td>
              <td className="py-1.5 text-end font-semibold tabular-nums">
                {e.pb}
                {e.improved ? (
                  <span className="ms-1 inline-flex items-center text-success">
                    <ArrowUp aria-hidden className="size-3" />
                    <span className="sr-only">{tx("new this season")}</span>
                  </span>
                ) : null}
              </td>
              <td className="py-1.5 text-end tabular-nums text-chalk/80">{e.seasonBest}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Body({ card }: { card: SportCard }): ReactNode {
  switch (card.layout) {
    case "rating":
      return <Rating c={card} />;
    case "lane":
      return <Lane c={card} />;
    case "ladder":
      return <Ladder c={card} />;
    case "statLine":
      return <StatLine c={card} />;
    case "belt":
      return <Belt c={card} />;
    case "level":
      return <Level c={card} />;
    case "pbBoard":
      return <PbBoard c={card} />;
  }
}

function tierOf(card: SportCard): Tier | null {
  return "tier" in card ? card.tier : null;
}

/**
 * The sport-dynamic player card: one component, the layout chosen by the sport's card
 * config. Always rendered on night (a card is an object, like a trading card), framed by
 * its tier colour, with the sport's surface pattern behind. Illustrative data; first name
 * only, never a school or location.
 */
export function PlayerCard({ card, className }: { card: SportCard; className?: string }) {
  const tx = useTx();
  const tier = tierOf(card);
  const frame = tier ? TIER_FRAME[tier].frame : "var(--chalk)";
  return (
    <article
      aria-label={tx("{sport} player card for {name} (illustrative)", {
        sport: tx(card.name),
        name: tx(card.athlete.firstName),
      })}
      className={cn(
        "dark relative flex w-[300px] max-w-full flex-col gap-4 overflow-hidden rounded-[10px] bg-night p-5 text-chalk",
        className,
      )}
      style={
        { boxShadow: `0 0 0 2px ${frame}, 0 24px 48px -20px oklch(0 0 0 / 0.55)` } as CSSProperties
      }
    >
      <SportPattern className="absolute inset-0 size-full text-chalk/[0.06]" kind={card.pattern} />
      <span
        aria-hidden
        className="absolute -end-8 -top-10 h-40 w-16 bg-(--sport-tint,var(--volt)) opacity-80 [transform:skewX(var(--lean))]"
      />
      <header className="relative flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-(--radius) bg-chalk/10">
            <Pictogram name={card.pictogram} size={20} />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-[13px] font-semibold">{tx(card.name)}</span>
            <span className="text-[10px] text-chalk/60">{tx(card.season)}</span>
          </span>
        </span>
        {tier ? <TierChip tier={tier} /> : null}
      </header>
      <div className="relative flex flex-col gap-4">
        <Body card={card} />
      </div>
      <footer className="relative mt-auto flex items-end justify-between border-t border-chalk/15 pt-3">
        <span>
          <span className="block font-display text-[26px] leading-none font-black uppercase italic">
            {tx(card.athlete.firstName)}
          </span>
          <span className="text-[10px] text-chalk/60">{tx(card.athlete.group)}</span>
        </span>
        <span className="type-label text-[9px] text-chalk/50">{tx("Illustrative")}</span>
      </footer>
    </article>
  );
}
