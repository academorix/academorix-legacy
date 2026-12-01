import { cn } from "@heroui/styles";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import type {
  ProductShot,
  SafetyPoint,
  SectionBase,
  SiteSettingsDoc,
} from "@/src/constants/marketing/content";
import { sanityLoader, urlFor } from "@/src/functions/sanity/image.function";

import { Cap, Eyebrow, Picto, Section, Title, type TitleSize } from "#components/land/kit/base";
import { Lift } from "#components/land/kit/frames";
import { LiveShot, liveShotKey } from "#components/land/kit/live-shot";
import { motion } from "#components/land/kit/motion";
import { Shot } from "#components/land/kit/shot";

/**
 * Proof points of a safety section (the board's `lr-pts`): an icon on its pale tile spanning two
 * lines, the point's title (an h3 under the section's h2) and one or two sentences. The points
 * rise in 60 ms apart once the list is in view (ACA-2302; settled under reduced motion).
 */
export function Points({
  items,
  className,
}: {
  items: readonly SafetyPoint[];
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <ul className={cn("flex flex-col gap-5 self-stretch", className)} {...motion("stagger")}>
      {items.map((p) => (
        <li
          key={p.title}
          className="grid grid-cols-[40px_minmax(0,1fr)] items-start gap-x-3.5 gap-y-1"
        >
          <Picto className="row-span-2 size-10!" icon={p.icon} size="sm" />
          <h3 className="ld-h4">{p.title}</h3>
          <p className="ld-small text-muted">{p.body}</p>
        </li>
      ))}
    </ul>
  );
}

/** The element lifted in front of a zoomed phone: the board's markup drawn live, else its picture. */
function LiftScreen({ shot }: { shot: ProductShot }) {
  const sanity = shot.image?.asset ? urlFor(shot.image).url() : null;
  const alt = shot.image?.alt || shot.alt;
  const live = sanity ? null : liveShotKey(shot.src);
  if (live) return <LiveShot alt={alt} name={live} theme={shot.theme} />;
  return (
    <Image
      alt={alt}
      height={shot.height}
      loader={sanity ? sanityLoader : undefined}
      sizes="300px"
      src={sanity ?? shot.src}
      width={shot.width}
    />
  );
}

/**
 * A screen of the safety page as the board frames it. A phone is the zoomed phone cut by its box
 * (PAGE-TYPES section 7 item 6) with one element lifted in front of it (`lift`, on the reading-start
 * side in the hero, the end side in the rows); a console screen sits in its tray, cut where the
 * board cuts it (the shot's `flush`). `width` is the board's drawn width; it narrows with the
 * column. `phoneShot` is the same screen composed for a phone (one column, fewer columns of a
 * table), drawn instead below 768 px so its words stay readable. The caption goes under the frame.
 */
export function SafetyShot({
  shot,
  phoneShot,
  settings,
  width,
  lift,
  liftWidth = 292,
  liftSide = "end",
  priority,
  className,
}: {
  shot: ProductShot;
  phoneShot?: ProductShot;
  settings: SiteSettingsDoc;
  width?: number;
  lift?: ProductShot;
  liftWidth?: number;
  liftSide?: "start" | "end";
  priority?: boolean;
  className?: string;
}) {
  const phone = shot.frame === "phone" || shot.frame === "android";
  const max = width ?? (phone ? 372 : 708);
  return (
    <div className={cn("sf-media", className)} style={{ maxWidth: `${max}px` }}>
      <div className="relative">
        <Shot
          caption={false}
          className={cn(phoneShot && "max-md:hidden")}
          priority={priority}
          shot={shot}
          sizes={phone ? "360px" : `(max-width: 899px) 92vw, ${max}px`}
          words={settings.land.status}
        />
        {phoneShot ? (
          <Shot
            caption={false}
            className="md:hidden"
            shot={phoneShot}
            sizes="92vw"
            words={settings.land.status}
          />
        ) : null}
        {lift ? (
          <Lift
            className={cn("sf-lift", liftSide === "start" ? "sf-lift-start" : "sf-lift-end")}
            style={{ ["--sf-lift-w" as string]: `${liftWidth}px` } as CSSProperties}
          >
            <LiftScreen shot={lift} />
          </Lift>
        ) : null}
      </div>
      {shot.caption ? <Cap>{shot.caption}</Cap> : null}
    </div>
  );
}

/**
 * One feature section of the safety page: eyebrow, title (its marked word on the lime slab), lede
 * and points beside a screen or a coded panel (`aside`). `flip` puts the picture on the
 * reading-start side on wide screens (the rows alternate down the page); on a phone the words
 * always come first.
 */
export function SafetyRow({
  section,
  media,
  flip,
  points,
  titleSize = "h2",
  children,
}: {
  section: SectionBase & { title?: string };
  /** The screen (`SafetyShot`) or a coded panel (the ratio rules). */
  media?: ReactNode;
  flip?: boolean;
  points: readonly SafetyPoint[];
  titleSize?: TitleSize;
  /** More under the points (the concern flow). */
  children?: ReactNode;
}) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className={cn(media ? "ld-frow" : "ld-narrow", media && flip && "flip")}>
        <div className="ld-ftext gap-5!">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          {section.title ? (
            <Title id={`${id}-heading`} mark={section.titleMark} size={titleSize}>
              {section.title}
            </Title>
          ) : null}
          {section.lede ? <p className="ld-body text-muted">{section.lede}</p> : null}
          <Points items={points} />
          {children}
        </div>
        {media ? <div className="flex min-w-0 justify-center">{media}</div> : null}
      </div>
    </Section>
  );
}
