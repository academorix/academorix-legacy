/**
 * `platformIntroHero` — the redesigned `/product` hero (ACA-2306, "Constellation hero" in
 * apps/academorix/help/src/internal/standards/ui.md 5g.2): the label, the display line with its marked word, the lede, the tools
 * it replaces (struck through, plain words, not controls) and the actions on the reading-start side;
 * on the far side one sample record card with the page's six areas around it. Each area is an anchor
 * link to its band, so the constellation is also the page's "On this page" navigation. Server
 * component; the run-once island (`./run-client`) only adds `data-run`.
 *
 * Motion (5g.11): the display line lands and the marker sweeps; the constellation runs ONCE on view:
 * the nodes pop 80 ms apart and a mark-colour pulse runs from the card to each node. Nothing loops.
 * Reduced motion: the settled frame. Phone: the nodes are a 2 × 3 grid under the card, no lines.
 */
import type { CSSProperties } from "react";

import type { PlatformIntroHeroSection } from "@/src/constants/marketing/content";

import { Marked } from "#components/land/kit/base";
import { Actions, Cta, type CtaVariant } from "#components/land/kit/cta";
import { Land, MotionRuntime, motion } from "#components/land/kit/motion";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { Lines, Tile } from "./parts";
import { RunOnView } from "./run-client";

const VARIANT: Record<string, CtaVariant> = {
  primary: "primary",
  secondary: "secondary",
  tertiary: "ghost",
};

/** Where the six nodes stand around the card, in percent of the box (reading-start side first). */
const NODE_AT = [
  [50, 7],
  [88, 28],
  [88, 72],
  [50, 93],
  [12, 72],
  [12, 28],
] as const;

export function PlatformIntroHero({ section }: SectionProps<PlatformIntroHeroSection>) {
  const id = section.anchor ?? section._key;
  const areas = section.areas.slice(0, NODE_AT.length);
  const rec = section.record;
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
            <ul aria-label={section.replacedLabel} className="pf-replaced">
              {section.replaced.map((r) => (
                <li key={r}>
                  <s>{r}</s>
                </li>
              ))}
            </ul>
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
            {areas.map((a, i) => (
              <path
                key={`l-${a.href}`}
                className="pf-ln"
                d={`M50 50 L${NODE_AT[i]![0]} ${NODE_AT[i]![1]}`}
              />
            ))}
            {areas.map((a, i) => (
              <path
                key={`p-${a.href}`}
                className="pf-pulse"
                d={`M50 50 L${NODE_AT[i]![0]} ${NODE_AT[i]![1]}`}
                pathLength={1}
                style={{ "--i": i } as CSSProperties}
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
            {areas.map((a, i) => (
              <li
                key={a.href}
                style={
                  {
                    "--x": `${NODE_AT[i]![0]}%`,
                    "--y": `${NODE_AT[i]![1]}%`,
                    "--i": i,
                  } as CSSProperties
                }
              >
                <SmartLink className="pf-node" href={a.href} icon={false}>
                  <Tile icon={a.icon} small />
                  <span className="flex min-w-0 flex-col">
                    <small aria-hidden="true">{a.number}</small>
                    <span>{a.label}</span>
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
