"use client";

import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import Link from "next/link";

import type { NavItem, NavPreview } from "@/lib/marketing/content";
import { sportCard } from "@/lib/marketing/sport-cards";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { useSiteCopy } from "../../site/site-copy";
import { Status } from "../badge";
import { AthleteScreen, CoachScreen, FamilyScreen } from "../phone";
import { PlayerCard } from "../player-card";
import { linkFocus } from "../nav-utils";
import { PRODUCT_SCREENS } from "./product-screens";
import { useTx } from "@/components/site/use-tx";

/** A phone screen, cropped to its top half — enough to recognise the persona's home. */
function MiniPhone({ children }: { children: React.ReactNode }) {
  return (
    <div className="light mx-auto h-[248px] w-[210px] overflow-hidden rounded-t-[28px] bg-night p-1.5 pb-0 shadow-(--overlay-shadow)">
      <div className="flex h-full flex-col gap-2.5 overflow-hidden rounded-t-[22px] bg-background px-3 pt-5 text-foreground [zoom:0.82]">
        {children}
      </div>
    </div>
  );
}

/** Owner: a console widget rather than a phone. */
function OwnerWidget() {
  const tx = useTx();
  const bars = [62, 71, 68, 80, 77, 84, 88, 91];
  return (
    <div className="light mx-auto flex w-[240px] flex-col gap-2.5 rounded-[8px] bg-background p-3 text-foreground shadow-(--overlay-shadow)">
      <p className="text-[11px] font-semibold">{tx("Overview · All branches")}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {[
          [tx("Athletes"), "642"],
          [tx("Attendance"), "87%"],
          [tx("Collected"), tx("AED 118k")],
          [tx("Overdue"), tx("AED 4.9k")],
        ].map(([k, v]) => (
          <div key={k} className="rounded-[4px] bg-surface-secondary p-1.5">
            <p className="text-[9px] text-muted">{k}</p>
            <p className="font-display text-[17px] leading-none font-black italic tabular-nums">
              {v}
            </p>
          </div>
        ))}
      </div>
      <div className="flex h-14 items-end gap-1 rounded-[4px] bg-surface-secondary p-1.5">
        {bars.map((b, i) => (
          <span
            key={i}
            className={cn(
              "flex-1 rounded-t-[2px]",
              i === bars.length - 1 ? "bg-mark" : "bg-foreground/20",
            )}
            style={{ height: `${b}%` }}
          />
        ))}
      </div>
      <Status className="self-start" kind="warning">
        {tx("1 session below ratio")}
      </Status>
    </div>
  );
}

/** The right-rail preview for a hovered persona or sport. Illustrative; hidden from AT (the link says where it goes). */
export function RailPreview({ preview }: { preview: Exclude<NavPreview, { kind: "screen" }> }) {
  const labels = useSiteCopy().settings.labels.nav;
  if (preview.kind === "sport") {
    const card = sportCard(preview.sport);
    return (
      <div aria-hidden className="flex flex-col items-center gap-3">
        <div className="[zoom:0.78]">
          <PlayerCard card={card} />
        </div>
        <p className="text-center text-xs text-muted">
          {card.name} · {card.inRegistry ? labels.liveCard : labels.plannedCard}
        </p>
      </div>
    );
  }
  const p = preview.persona;
  return (
    <div aria-hidden className="flex flex-col gap-4">
      {p === "owner" ? (
        <OwnerWidget />
      ) : (
        <MiniPhone>
          {p === "coach" ? <CoachScreen /> : p === "parent" ? <FamilyScreen /> : <AthleteScreen />}
        </MiniPhone>
      )}
      <div className="flex flex-col gap-1">
        <p className="type-label text-[10px] text-muted">{labels.personas[p]}</p>
        <p className="text-sm leading-snug">“{preview.proof}”</p>
      </div>
    </div>
  );
}

/**
 * Mini engine diagram: records → analysis → drafts, with data dots flowing (static under reduced
 * motion). The dots are a CSS loop on the compositor: an endless decorative loop doesn't need a
 * JS animation, and Motion's keyframe loop on these circles parked them on the last frame.
 */
export function MiniEngine() {
  const tx = useTx();
  const nodes = [
    { x: 24, label: "Records" },
    { x: 120, label: "Analysis" },
    { x: 216, label: "Drafts" },
  ];
  return (
    <svg aria-hidden className="w-full text-foreground" viewBox="0 0 240 64">
      <path
        d="M36 24h72M132 24h72"
        fill="none"
        stroke="currentColor"
        strokeDasharray="3 5"
        strokeOpacity={0.35}
        strokeWidth={2}
      />
      {nodes.map((n, i) => (
        <g key={n.label}>
          <rect
            className={
              i === 1 ? "fill-accent-soft stroke-mark" : "fill-surface stroke-foreground/30"
            }
            height={24}
            rx={4}
            strokeWidth={1.5}
            width={24}
            x={n.x - 12}
            y={12}
          />
          <text className="fill-muted text-[9px]" textAnchor="middle" x={n.x} y={58}>
            {tx(n.label)}
          </text>
        </g>
      ))}
      <style>{`
        @keyframes mini-engine-flow { from { transform: translateX(0); } to { transform: translateX(72px); } }
        .mini-engine-dot { transform: translateX(36px); }
        @media (prefers-reduced-motion: no-preference) {
          .mini-engine-dot { animation: mini-engine-flow 1.6s linear infinite; }
        }
      `}</style>
      {[0, 1].map((seg) =>
        [0, 1].map((k) => (
          <circle
            key={`${seg}-${k}`}
            className="mini-engine-dot fill-mark"
            cx={36 + seg * 96}
            cy={24}
            r={3}
            style={{ animationDelay: `${k * 0.8 + seg * 0.4}s` }}
          />
        )),
      )}
    </svg>
  );
}

/**
 * A real product screenshot (or, once the owner uploads one, a licensed photo) for the
 * hovered Solutions item, with its one-line benefit and a "Learn more" link to its page.
 */
export function ScreenPreview({
  preview,
  item,
  onNavigate,
}: {
  preview: Extract<NavPreview, { kind: "screen" }>;
  item: NavItem | null;
  onNavigate: () => void;
}) {
  const { learnMore } = useSiteCopy().settings.labels.nav;
  const screen = PRODUCT_SCREENS[preview.screen];
  const photo = item?.image?.asset ? item.image : null;
  return (
    <div className="flex flex-col gap-3">
      <div
        className={cn(
          "relative isolate aspect-[4/3] w-full overflow-hidden rounded-[6px] bg-night shadow-(--surface-shadow)",
          !photo && screen.surface === "app" && "flex justify-center pt-4",
        )}
      >
        {photo ? (
          <Image
            alt={photo.alt}
            className="size-full object-cover"
            height={420}
            loader={sanityLoader}
            src={urlFor(photo).url()}
            sizes="560px"
            width={560}
          />
        ) : screen.surface === "app" ? (
          <>
            <div
              aria-hidden
              className="brand-pattern-lanes dark absolute inset-0 -z-[1] opacity-80"
            />
            <Image
              alt={preview.alt}
              className="h-auto w-[64%] self-start rounded-t-[14px] shadow-[0_0_0_4px_oklch(0.18_0_0)]"
              height={screen.height}
              src={screen.src}
              unoptimized
              width={screen.width}
            />
          </>
        ) : (
          <Image
            alt={preview.alt}
            className="size-full object-cover"
            height={screen.height}
            src={screen.src}
            unoptimized
            width={screen.width}
          />
        )}
      </div>
      <p className="text-sm leading-snug">{preview.proof}</p>
      {item ? (
        <Link
          className={cn(
            "group inline-flex items-center gap-1.5 self-start text-sm font-semibold text-link",
            linkFocus,
          )}
          href={item.href}
          onClick={onNavigate}
        >
          {learnMore}
          <span className="sr-only">: {item.title}</span>
          <ArrowRight
            aria-hidden
            className="size-4 transition-transform duration-(--motion-quick) group-hover:translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      ) : null}
    </div>
  );
}
