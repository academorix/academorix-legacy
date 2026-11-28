/**
 * `platformIntroHero` — the redesigned `/product` hero (ACA-2306, "Constellation hero" in
 * docs/standards/ui.md 5g.2): the label, the display line with its marked word, the lede, the tools
 * it replaces (a before → after row, ui.md 5g.2 "Before → after": never struck through) and the
 * actions on the reading-start side;
 * on the far side one sample record card with the page's six areas around it. Each area is an anchor
 * link to its band, so the constellation is also the page's "On this page" navigation. Server
 * component; the run-once island (`./run-client`) only adds `data-run`.
 *
 * Motion (5g.11): the display line lands and the marker sweeps; the constellation runs ONCE on view:
 * the nodes pop 80 ms apart and a mark-colour pulse runs from the card to each node. Nothing loops.
 * Reduced motion: the settled frame. Phone: the nodes are a 2 × 3 grid under the card, no lines.
 *
 * The replaced tools (owner, 28 Nov: "why line-through"): quiet chips, each with the brand's leaning
 * slash across its start edge, an arrow, then one volt "after" chip ("Replaced by one record"). Each
 * tool's list item says the change in words for a screen reader ("Booking tool, replaced by one
 * record", `replacedItem`); the slash and the arrow are decoration. Once on view the chips slide a few
 * pixels toward the after chip and settle (`RunOnView`); still under reduced motion.
 *
 * The record card is a surface with one edge and no shadow (ui.md "Surfaces"); the nodes stay inside
 * the picture's box (a side node holds its outer edge to the box), so nothing hangs past the column.
 * The hub's new look is pending the owner (28 Nov stills): this is the rule until then.
 */
import { ArrowRight } from "@gravity-ui/icons";
import type { CSSProperties } from "react";

import type { PlatformIntroHeroSection } from "@/lib/marketing/content";

import { Marked } from "../../kit/base";
import { Actions, Cta, type CtaVariant } from "../../kit/cta";
import { Land, MotionRuntime, motion } from "../../kit/motion";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";
import { Lines, Tile } from "./parts";
import { RunOnView } from "./run-client";

/** Inline custom properties, typed without a cast (the Vars pattern of `kit/motion.tsx`). */
type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;
const vars = (v: Vars): CSSProperties => v;

const VARIANT: Record<string, CtaVariant> = {
  primary: "primary",
  secondary: "secondary",
  tertiary: "ghost",
};

/**
 * Where the six nodes stand around the card, in percent of the box, and which edge holds them: a node
 * on the end side keeps its end edge on the box, one on the start side its start edge, a top or bottom
 * node is centred (the lines meet the box at `x`, `y`; they mirror around the middle).
 */
const NODE_AT: readonly { x: number; y: number; side: "mid" | "end" | "start" }[] = [
  { x: 50, y: 7, side: "mid" },
  { x: 88, y: 28, side: "end" },
  { x: 88, y: 72, side: "end" },
  { x: 50, y: 93, side: "mid" },
  { x: 12, y: 72, side: "start" },
  { x: 12, y: 28, side: "start" },
];

const fill = (s: string, v: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

export function PlatformIntroHero({ section }: SectionProps<PlatformIntroHeroSection>) {
  const id = section.anchor ?? section._key;
  const placed = section.areas.flatMap((area, i) => {
    const at = NODE_AT[i];
    return at ? [{ area, at, i }] : [];
  });
  const rec = section.record;
  const after = section.replacedBy;
  const itemText = section.replacedItem;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec pf-sec pf-ix" id={id}>
      <MotionRuntime />
      <div className="ld-wrap pf-ix-grid">
        <div className="pf-ix-copy">
          {section.eyebrow ? (
            <p className="pf-label">
              <b>{section.eyebrow}</b>
              {section.eyebrowNote ? (
                <>
                  <span aria-hidden="true">·</span>
                  {section.eyebrowNote}
                </>
              ) : null}
            </p>
          ) : null}
          <h1 className="ld-display pf-h1" id={`${id}-heading`} {...motion("mark")}>
            <Land>
              <Marked mark={section.titleMark} title={section.title} />
            </Land>
          </h1>
          <p className="pf-lead">{section.body}</p>
          {section.replaced.length ? (
            <RunOnView className="pf-swap">
              <ul aria-label={section.replacedLabel} className="pf-replaced">
                {section.replaced.map((r, i) => (
                  <li key={r} style={vars({ "--i": i })}>
                    <span aria-hidden={itemText ? true : undefined} className="pf-was">
                      <i aria-hidden="true" className="pf-was-slash" />
                      {r}
                    </span>
                    {itemText ? (
                      <span className="sr-only">{fill(itemText, { tool: r })}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
              {after ? (
                <>
                  <ArrowRight aria-hidden="true" className="pf-swap-arrow rtl:-scale-x-100" />
                  <p aria-hidden={itemText ? true : undefined} className="pf-now">
                    <i aria-hidden="true" className="pf-now-bars">
                      <b />
                      <b />
                    </i>
                    {after}
                  </p>
                </>
              ) : null}
            </RunOnView>
          ) : null}
          {section.ctas.length ? (
            <div {...motion("stagger")}>
              <Actions>
                {section.ctas.map((c, i) => (
                  <Cta
                    key={c.href + c.label}
                    href={c.href}
                    size="lg"
                    variant={VARIANT[c.variant ?? (i ? "secondary" : "primary")] ?? "secondary"}
                  >
                    {c.label}
                  </Cta>
                ))}
              </Actions>
            </div>
          ) : null}
        </div>
        <RunOnView as="nav" className="pf-con" label={section.areasLabel}>
          <svg
            aria-hidden="true"
            className="pf-con-lines"
            preserveAspectRatio="none"
            viewBox="0 0 100 100"
          >
            {placed.map(({ area, at }) => (
              <path key={`l-${area.href}`} className="pf-ln" d={`M50 50 L${at.x} ${at.y}`} />
            ))}
            {placed.map(({ area, at, i }) => (
              <path
                key={`p-${area.href}`}
                className="pf-pulse"
                d={`M50 50 L${at.x} ${at.y}`}
                pathLength={1}
                style={vars({ "--i": i })}
              />
            ))}
          </svg>
          <div aria-label={rec.label} className="pf-rec" role="group">
            <span className="pf-rec-h">
              <span aria-hidden="true" className="pf-ava">
                {rec.badge}
              </span>
              <span className="flex min-w-0 flex-col">
                <b>{rec.title}</b>
                <span className="pf-cap">{rec.note}</span>
              </span>
            </span>
            <Lines lines={rec.rows} />
          </div>
          <ul className="pf-nodes">
            {placed.map(({ area, at, i }) => (
              <li key={area.href} data-side={at.side} style={vars({ "--y": `${at.y}%`, "--i": i })}>
                <SmartLink className="pf-node" href={area.href} icon={false}>
                  <Tile icon={area.icon} small />
                  <span className="flex min-w-0 flex-col">
                    <small aria-hidden="true">{area.number}</small>
                    <span>{area.label}</span>
                  </span>
                </SmartLink>
              </li>
            ))}
          </ul>
        </RunOnView>
      </div>
    </section>
  );
}
