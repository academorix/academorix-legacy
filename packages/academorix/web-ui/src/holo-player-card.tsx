"use client";

import type { HoloCardDress } from "@academorix/brand/card-frames";
import { HoloCard } from "@heroui-pro/react/holo-card";
import { clsx } from "clsx";
import type { ReactNode } from "react";

/**
 * The tier's notches: one slanted bar per notch, in the frame's edge colour (Bronze 1 to Elite 4).
 * Decorative: the tier's name beside them carries the meaning.
 */
export function CardNotches({ count, color }: { count: number; color: string }) {
  if (count <= 0) return null;
  return (
    <svg aria-hidden="true" height={10} width={count * 9}>
      {Array.from({ length: count }, (_, i) => {
        const x = i * 9;
        return (
          <polygon key={i} fill={color} points={`${x + 2.1},0 ${x + 7},0 ${x + 4.9},10 ${x},10`} />
        );
      })}
    </svg>
  );
}

/** What a card's face shows. Words come from the caller (its own dictionary), already translated. */
export interface HoloCardFace {
  /** The sport's pictogram, drawn by the caller's pictogram part. */
  pictogram: ReactNode;
  /** The sport line ("Football", "Football · 2026/27"). */
  sport: string;
  /** The tier's notches (0 when the card carries no metal). */
  notches: number;
  /** The tier's name or the card's own word ("Gold", "Best times"); none on a plain card. */
  tier?: string;
  /** The face's middle: the figure and the stats in the card's layout. */
  body: ReactNode;
  /** Lines under the middle (rated against, a special card). */
  lines?: ReactNode;
  /** The portrait tile (a consented photo or the athlete's character). */
  portrait?: ReactNode;
  /** The athlete's name, in the page's script. */
  name: string;
  /** The group line ("U12 Girls · 2026/27"). */
  group?: string | null;
}

export interface HoloPlayerCardProps {
  /** The brand's one holo dressing for the card (`holoCardDress`, `@academorix/brand/card-frames`). */
  dress: HoloCardDress;
  /** The texture in the literal colour of the theme the card stands on. */
  patternSrc: string;
  face: HoloCardFace;
  /** The sentence a screen reader hears for the card (its figcaption). */
  summary: string;
  /** The figure's accessible name where the summary would repeat one beside it. */
  label?: string;
  /** How far the card leans on the pointer, in degrees (HoloCard's default when left out). */
  maxTilt?: number;
  /** Whether a touch tilts the card (off in a scene, so a touch scroll stays with the page). */
  tiltOnTouch?: boolean;
  className?: string;
  /** The tier, as a data attribute for the caller's stylesheet. */
  tierKey?: string;
}

/**
 * The holo player card (docs/standards/ui.md 5g.11 "Holo player cards"), one copy for the console's
 * card preview and the website's cards: HeroUI Pro `HoloCard` dressed by the brand's one holo
 * dressing, with the face the console draws (the sport line with the tier's notches and name, the
 * card's middle, the portrait and the name plate). It tilts and its light follows the pointer, with
 * NO sheen or glare on any tier (owner, round 5: no white glow); under `prefers-reduced-motion`
 * HoloCard stays flat and still on its own. The face is a picture: a screen reader hears `summary`.
 */
export function HoloPlayerCard({
  dress,
  patternSrc,
  face,
  summary,
  label,
  maxTilt,
  tiltOnTouch,
  className,
  tierKey,
}: HoloPlayerCardProps) {
  const { frame } = dress;
  return (
    <figure aria-label={label} className={clsx("m-0", className)} data-tier={tierKey}>
      <HoloCard
        gradient={dress.gradient}
        maxTilt={maxTilt}
        patternSize={dress.patternSize}
        patternSrc={patternSrc}
        // the card keeps its size in any row it stands in; the brand's variables size it
        style={{ flex: "none", ...dress.vars }}
        tiltOnTouch={tiltOnTouch}
      >
        <HoloCard.Rotator>
          <HoloCard.Frame>
            <HoloCard.Surface style={dress.edge}>
              <HoloCard.Pattern />
              <HoloCard.Inset />
              <HoloCard.Content>
                <div
                  aria-hidden="true"
                  className="flex h-full w-full flex-col gap-3 p-5 text-start"
                  style={{ color: frame.token.ink }}
                >
                  <div className="flex items-center gap-2">
                    {face.pictogram}
                    <span className="flex-1 truncate type-caption font-semibold uppercase tracking-wider opacity-75">
                      {face.sport}
                    </span>
                    <CardNotches color={frame.token.edge} count={face.notches} />
                    {face.tier ? (
                      <span className="type-caption font-bold uppercase">{face.tier}</span>
                    ) : null}
                  </div>
                  <div className="flex-1">{face.body}</div>
                  {face.lines}
                  <div className="flex items-end gap-3">
                    {face.portrait}
                    <div className="min-w-0">
                      <div
                        className="truncate font-[family-name:var(--font-display)] type-h2 font-extrabold uppercase"
                        title={face.name}
                      >
                        <bdi dir="auto">{face.name}</bdi>
                      </div>
                      {face.group ? (
                        <div className="truncate type-small opacity-70" title={face.group}>
                          <bdi dir="auto">{face.group}</bdi>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </HoloCard.Content>
            </HoloCard.Surface>
          </HoloCard.Frame>
        </HoloCard.Rotator>
      </HoloCard>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
