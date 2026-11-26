/**
 * Small parts the Enterprise page's sections share: the band (`EntSec`, full width, plain, raised
 * or the page's one inverse stage), the label over a title (`EntLabel`), the academy crest, the
 * flag of a country and a part of a product screen cut by its card (`EntPart`). The page follows
 * the visitor's theme (Light / Dark / System, ACA-2328; it was one of the "two dark pages" of the
 * 15 Nov rule): no band forces a tone, except the one inverse stage, the product screens under the
 * hero (PAGE-TYPES 18: Night on a light page, Paper on a dark page). Styles:
 * styles/land/orgs.css (`en-*`).
 */
import { Clock, Flask } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AE, BH, QA, SA } from "country-flag-icons/react/3x2";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import { InverseStage } from "../../kit/inverse-stage";
import { LiveShot, liveShotKey } from "../../kit/live-shot";
import type { EntCrop, EntLabel as EntLabelData, ProductShot } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

/**
 * One band of the page, in the visitor's theme, full width; `raised` takes the one raised band
 * colour. `inverse` makes it the page's one inverse stage instead: the kit's `InverseStage`, a
 * panel in the opposite tone (`en-stage`, not `en-band`: land.css 0d draws panels, never bands).
 */
export function EntSec({
  id,
  labelledBy,
  label,
  raised,
  inverse,
  flushBottom,
  noTop,
  className,
  children,
}: {
  id?: string;
  /** The id of the section's heading. */
  labelledBy?: string;
  /** An accessible name when the section has no heading. */
  label?: string;
  raised?: boolean;
  /** The page's one inverse stage (PAGE-TYPES 18); only one band of the page sets it. */
  inverse?: boolean;
  /** The band's bottom edge cuts what is in it (no space under it). */
  flushBottom?: boolean;
  /** No space above (the band follows one of the same colour). */
  noTop?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const props = {
    "aria-label": labelledBy ? undefined : label,
    "aria-labelledby": labelledBy,
    className: cn(
      inverse ? "en-stage" : "en-band",
      raised && "raised",
      flushBottom && "flush-b",
      noTop && "no-top",
      className,
    ),
    id,
  };
  const inner = <div className="ld-wrap">{children}</div>;
  return inverse ? (
    <InverseStage {...props}>{inner}</InverseStage>
  ) : (
    <section {...props}>{inner}</section>
  );
}

/** The label over a title: a slanted mark, the strong words, then a muted rest. */
export function EntLabel({ label, className }: { label: EntLabelData; className?: string }) {
  return (
    <p className={cn("en-label", className)}>
      <b>{label.lead}</b>
      {label.rest ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{label.rest}</span>
        </>
      ) : null}
    </p>
  );
}

/** A "Coming" or "Beta" chip, drawn as the board draws both (the quiet coming tone). */
export function EntChip({
  kind,
  words,
}: {
  kind: "coming" | "beta";
  words: { coming: string; beta: string };
}) {
  const I = kind === "beta" ? Flask : Clock;
  return (
    <span className="ld-st coming">
      <I aria-hidden="true" />
      {words[kind]}
    </span>
  );
}

/** An academy's crest: the shield with the brand's slanted mark (decorative). */
export function EntCrest({ size }: { size?: "s" | "l" }) {
  return <span aria-hidden="true" className={cn("en-crest", size)} />;
}

const FLAGS = { AE, BH, QA, SA } as const;

/** The flag of a country beside its name (decorative: the name says it). */
export function EntFlag({ country }: { country: string }) {
  const F = FLAGS[country as keyof typeof FLAGS];
  if (!F) return null;
  return (
    <span aria-hidden="true" className="en-flag">
      <F className="block size-full" />
    </span>
  );
}

/**
 * A part of a product screen at real size, set on its card's top and cut by the card's edges
 * (PAGE-TYPES section 7: a part, never the whole; the cut edges are straight). Drawn live when the
 * screen has its markup, else its picture; an image uploaded in Sanity wins.
 */
export function EntPart({
  shot,
  crop,
  className,
}: {
  shot: ProductShot;
  crop?: EntCrop;
  className?: string;
}) {
  const sanity = shot.image?.asset ? urlFor(shot.image).url() : null;
  const live = sanity ? null : liveShotKey(shot.src);
  const style = {
    ...(crop?.width ? { "--en-crop-w": `${crop.width}px` } : {}),
    ...(crop?.start !== undefined ? { "--en-crop-s": `${crop.start}px` } : {}),
  } as CSSProperties;
  return (
    // A captured dark screen keeps its own dark ground and hairline around it on a light page.
    <div className={cn("en-crop", shot.theme === "dark" && "dark", className)} style={style}>
      {live ? (
        <LiveShot alt={shot.image?.alt || shot.alt} name={live} theme={shot.theme} />
      ) : (
        <Image
          alt={shot.image?.alt || shot.alt}
          height={shot.height}
          loader={sanity ? sanityLoader : undefined}
          sizes="440px"
          src={sanity ?? shot.src}
          width={shot.width}
        />
      )}
    </div>
  );
}
