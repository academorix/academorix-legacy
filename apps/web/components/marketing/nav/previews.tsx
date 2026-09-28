"use client";

import { cn } from "@heroui/styles";
import { motion, useReducedMotion } from "motion/react";

import type { NavPreview } from "@/lib/marketing/content";
import { sportCard } from "@/lib/marketing/sport-cards";

import { Status } from "../badge";
import { AthleteScreen, CoachScreen, FamilyScreen } from "../phone";
import { PlayerCard } from "../player-card";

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
  const bars = [62, 71, 68, 80, 77, 84, 88, 91];
  return (
    <div className="light mx-auto flex w-[240px] flex-col gap-2.5 rounded-[8px] bg-background p-3 text-foreground shadow-(--overlay-shadow)">
      <p className="text-[11px] font-semibold">Overview · All branches</p>
      <div className="grid grid-cols-2 gap-1.5">
        {[
          ["Athletes", "642"],
          ["Attendance", "87%"],
          ["Collected", "AED 118k"],
          ["Overdue", "AED 4.9k"],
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
        1 session below ratio
      </Status>
    </div>
  );
}

const PERSONA_LABEL = {
  owner: "Owner console",
  coach: "Coach app",
  parent: "Family app",
  athlete: "Athlete app",
} as const;

/** The right-rail preview for a hovered persona or sport. Illustrative; hidden from AT (the link says where it goes). */
export function RailPreview({ preview }: { preview: NavPreview }) {
  if (preview.kind === "sport") {
    const card = sportCard(preview.sport);
    return (
      <div aria-hidden className="flex flex-col items-center gap-3">
        <div className="[zoom:0.78]">
          <PlayerCard card={card} />
        </div>
        <p className="text-center text-xs text-muted">
          {card.name} · {card.inRegistry ? "live card" : "planned card"}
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
        <p className="type-label text-[10px] text-muted">{PERSONA_LABEL[p]}</p>
        <p className="text-sm leading-snug">“{preview.proof}”</p>
      </div>
    </div>
  );
}

/** Mini engine diagram: records → analysis → drafts, with data dots flowing (static under reduced motion). */
export function MiniEngine() {
  const reduce = useReducedMotion();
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
            {n.label}
          </text>
        </g>
      ))}
      {[0, 1].map((seg) =>
        [0, 1].map((k) => (
          <motion.circle
            key={`${seg}-${k}`}
            animate={reduce ? { cx: 72 + seg * 96 } : { cx: [36 + seg * 96, 108 + seg * 96] }}
            className="fill-mark"
            cy={24}
            initial={false}
            r={3}
            transition={
              reduce
                ? { duration: 0 }
                : { duration: 1.6, delay: k * 0.8 + seg * 0.4, repeat: Infinity, ease: "linear" }
            }
          />
        )),
      )}
    </svg>
  );
}
