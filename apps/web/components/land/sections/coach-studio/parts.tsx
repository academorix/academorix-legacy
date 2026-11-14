import { ArrowsRotateRight, CirclePlus, PaperPlane, Square, Stopwatch } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { ComponentType, ReactNode, SVGProps } from "react";

import type {
  ProductShot,
  StudioMatch,
  StudioPlan,
  StudioProgramme,
} from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { Status } from "../../kit/base";

/**
 * Small drawings shared by the Coach Studio sections: a session plan and a match on the touchline,
 * written as words (they are the boards' redrawn product cards, kept as text so they translate and
 * read aloud). Decorative chrome only; every word comes from the content document.
 */

/** A sport or team tag in its programme colour (sport colours appear on tags only). */
export function ProgTag({
  programme = "team",
  children,
  className,
}: {
  programme?: StudioProgramme;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("cs-tag", className)} data-programme={programme}>
      {children}
    </span>
  );
}

/**
 * A session plan. `full` (the week's Tuesday card): times, a bar of the blocks by length and the
 * equipment to set up. Otherwise the compact plan of the line's second stop, with the drill's
 * block (the second) picked out.
 */
export function PlanCard({ plan, full }: { plan: StudioPlan; full?: boolean }) {
  const total = plan.blocks.reduce((n, b) => n + (Number.parseInt(b.minutes, 10) || 0), 0) || 1;
  return (
    <div className={cn("flex flex-col", full ? "gap-3" : "gap-2")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-[13px] font-semibold">{plan.date}</b>
        <Status kind="ok">{plan.fit}</Status>
      </div>
      {full ? (
        <span aria-hidden="true" className="cs-tlbar">
          {plan.blocks.map((b, i) => (
            <i
              key={b.title}
              className={i === 0 ? "on" : undefined}
              style={{ flexGrow: (Number.parseInt(b.minutes, 10) || 1) / total }}
            />
          ))}
        </span>
      ) : null}
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {plan.blocks.map((b, i) => (
          <li key={b.title} className={cn("cs-tlrow", full ? "full" : i === 1 && "on")}>
            {full && b.time ? <span className="text-[13px] text-muted">{b.time}</span> : null}
            {full ? (
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[12px] text-muted">{b.label}</span>
                <b className="font-semibold">{b.title}</b>
              </span>
            ) : (
              <>
                <span className="text-[12px] text-muted">{b.label}</span>
                <b className="min-w-0 font-semibold">{b.title}</b>
              </>
            )}
            <span className="text-end text-[13px] tabular-nums">{b.minutes}</span>
          </li>
        ))}
      </ol>
      {full && plan.kit?.length ? (
        <>
          {plan.kitLabel ? <p className="ld-label m-0 mt-2 text-muted">{plan.kitLabel}</p> : null}
          <ul className="cs-kit">
            {plan.kit.map((k) => (
              <li key={k.label}>
                <b>{k.count}</b>
                {k.label}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** The icons of the event buttons, in the order the boards draw them. */
const EVENT_ICONS: ComponentType<SVGProps<SVGSVGElement>>[] = [
  CirclePlus,
  CirclePlus,
  PaperPlane,
  ArrowsRotateRight,
  Square,
  Stopwatch,
];

/**
 * A match on the touchline: the tag and live chip, the score, the event buttons (a picture of
 * them, not pressable: the first drawn as pressed) and the log. `compact` is the line's fourth stop.
 */
export function MatchCard({ match, compact }: { match: StudioMatch; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col", compact ? "gap-3" : "gap-4")}>
      <div className="flex flex-wrap items-center gap-2">
        <ProgTag programme={match.programme}>{match.tag}</ProgTag>
        <Status kind="ok">{match.live}</Status>
        {match.clock ? (
          <span className="ms-auto text-[13px] text-muted tabular-nums">{match.clock}</span>
        ) : null}
      </div>
      <div className={cn("cs-score", compact && "compact")}>
        <span className="flex min-w-0 flex-col gap-1">
          <b className="text-sm font-semibold">{match.home}</b>
          {!compact && match.homeNote ? (
            <span className="text-[12px] text-muted">{match.homeNote}</span>
          ) : null}
        </span>
        <span className="flex items-center gap-2.5">
          <b className="cs-sc">{match.homeScore}</b>
          <span className="text-muted">{match.to}</span>
          <b className="cs-sc">{match.awayScore}</b>
        </span>
        <span className="flex min-w-0 flex-col gap-1 text-end">
          <b className="text-sm font-semibold">{match.away}</b>
          {!compact && match.awayNote ? (
            <span className="text-[12px] text-muted">{match.awayNote}</span>
          ) : null}
        </span>
      </div>
      {compact && match.homeNote ? (
        <span className="text-[12px] text-muted">{match.homeNote}</span>
      ) : null}
      {!compact && match.events?.length ? (
        <ul className="cs-evs">
          {match.events.map((e, i) => {
            const I = EVENT_ICONS[i] ?? CirclePlus;
            return (
              <li key={e} className={i === 0 ? "on" : undefined}>
                <I />
                <span className="truncate">{e}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <ul className="cs-log">
        {match.log.map((l) => (
          <li key={l.minute + l.text}>
            <b>{l.minute}</b>
            <span className="min-w-0">{l.text}</span>
            <span className="text-[12px] text-muted">{l.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A shot's picture: the image uploaded in Sanity, else the one shipped with the site. */
export function ShotImage({
  shot,
  sizes,
  className,
}: {
  shot: ProductShot;
  sizes: string;
  className?: string;
}) {
  const sanity = shot.image?.asset ? urlFor(shot.image).url() : null;
  return (
    <Image
      alt={shot.image?.alt || shot.alt}
      className={className}
      height={shot.height}
      loader={sanity ? sanityLoader : undefined}
      sizes={sizes}
      src={sanity ?? shot.src}
      width={shot.width}
    />
  );
}
