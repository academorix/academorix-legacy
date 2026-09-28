/**
 * Small building blocks shared by the safety and trust sections: a mockup frame, abstract
 * person tiles (pictograms, never faces), a proof-point list and a two-column split layout.
 */
import type { PictogramName } from "@academorix/brand/pictograms";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { SafetyPoint, SectionBase } from "@/lib/marketing/content";

import { Icon } from "../icon";
import { Pictogram } from "../pictogram";
import { SectionShell, cardCls } from "../sections/shell";

/**
 * An illustrative mockup: announced as one image with `label`, inner markup hidden from
 * assistive tech. Use for pure illustration only — never wrap real controls in it.
 */
export function MockFrame({
  label,
  children,
  className,
  plain,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  /** Skip the card surface (for mockups that draw their own). */
  plain?: boolean;
}) {
  return (
    <figure aria-label={label} className={cn("m-0 min-w-0", className)} role="img">
      <div aria-hidden className={cn(!plain && cardCls, !plain && "p-4 sm:p-5")}>
        {children}
      </div>
    </figure>
  );
}

const TINTS = [
  "bg-(--programme-team-soft) text-(--programme-team-soft-foreground)",
  "bg-(--programme-aquatic-soft) text-(--programme-aquatic-soft-foreground)",
  "bg-(--programme-individual-soft) text-(--programme-individual-soft-foreground)",
  "bg-(--programme-community-soft) text-(--programme-community-soft-foreground)",
  "bg-(--programme-academic-soft) text-(--programme-academic-soft-foreground)",
] as const;

function tintFor(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

/** An abstract "photo": a tinted tile with a brand pictogram. Children never get faces. */
export function PersonTile({
  name,
  pictogram = "guardian",
  size = "md",
  className,
}: {
  name: string;
  pictogram?: PictogramName;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const box = size === "sm" ? "size-8" : size === "lg" ? "size-14" : "size-10";
  const px = size === "sm" ? 16 : size === "lg" ? 28 : 20;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-(--radius)",
        box,
        tintFor(name),
        className,
      )}
    >
      <Pictogram name={pictogram} size={px} />
    </span>
  );
}

/** Proof points beside a mockup: icon, title, body. */
export function Points({ items, className }: { items: SafetyPoint[]; className?: string }) {
  return (
    <ul className={cn("flex flex-col gap-6", className)}>
      {items.map((p) => (
        <li key={p.title} className="flex gap-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
            <Icon className="size-5" name={p.icon ?? "check"} />
          </span>
          <div className="flex flex-col gap-1">
            <h3 className="type-h3">{p.title}</h3>
            <p className="text-sm text-muted">{p.body}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Section frame with a mockup and an aside, side by side on wide screens. */
export function Split({
  section,
  mockup,
  aside,
  reverse,
  wideMockup,
}: {
  section: SectionBase;
  mockup: ReactNode;
  aside: ReactNode;
  /** Put the mockup on the end side on wide screens. */
  reverse?: boolean;
  /** Give the mockup the larger column. */
  wideMockup?: boolean;
}) {
  return (
    <SectionShell section={section}>
      <div
        className={cn(
          "grid items-center gap-10 lg:gap-16",
          !wideMockup && "lg:grid-cols-2",
          wideMockup && (reverse ? "lg:grid-cols-[1fr_1.3fr]" : "lg:grid-cols-[1.3fr_1fr]"),
        )}
      >
        <div className={cn("min-w-0", reverse && "lg:order-2")}>{mockup}</div>
        <div className={cn("min-w-0", reverse && "lg:order-1")}>{aside}</div>
      </div>
    </SectionShell>
  );
}

/** A tiny app header bar used at the top of mockups. */
export function MockHeader({
  title,
  meta,
  aside,
}: {
  title: string;
  meta?: string;
  aside?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3 border-b border-separator pb-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{title}</p>
        {meta ? <p className="truncate text-xs text-muted">{meta}</p> : null}
      </div>
      {aside}
    </div>
  );
}
