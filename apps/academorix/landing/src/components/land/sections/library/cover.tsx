/**
 * How the library pictures things (board "covers" and cut frames):
 *
 * - `Cover`: a document's cover, a brand illustration large on the night or the pale lime panel
 *   with its small label and the speed bars, or a captured page or screen on the tray;
 * - `Picture`: a captured screen or page drawn live (the board's markup) with the picture as its
 *   fallback, no frame;
 * - `CutShot`: a screen at real size in its calm frame, cut by its box (a part of the screen,
 *   never the whole: PAGE-TYPES section 7);
 * - `FitShot`: a whole screen at its own proportions in its calm frame, on a pad that fits it
 *   (the releases: ACA-2346).
 */
import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { ILLUSTRATION_NAMES } from "@academorix/brand/illustrations";
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import { BrandIllustration } from "@/src/components/site/spot-illustration";
import type { LibraryCover, ProductShot } from "@/src/constants/marketing/content";

import { Bars, Marked } from "#components/land/kit/base";
import { LiveShot, liveShotKey } from "#components/land/kit/live-shot";
import { Shot } from "#components/land/kit/shot";

const isArt = (name?: string): name is BrandIllustrationName =>
  Boolean(name && (ILLUSTRATION_NAMES as readonly string[]).includes(name));

/** A captured screen or page without a frame: live markup when built, else the picture. */
export function Picture({
  shot,
  sizes = "320px",
  className,
}: {
  shot: ProductShot;
  sizes?: string;
  className?: string;
}) {
  const live = liveShotKey(shot.src);
  return (
    <div className={cn("rs-pic", className)}>
      {live ? (
        <LiveShot alt={shot.alt} name={live} theme={shot.theme} />
      ) : (
        <Image
          alt={shot.alt}
          height={shot.height}
          sizes={sizes}
          src={shot.src}
          width={shot.width}
        />
      )}
    </div>
  );
}

/** A brand illustration by name; nothing for a name the set does not have. */
export function Art({ name, className }: { name?: string; className?: string }) {
  if (!isArt(name)) return null;
  return (
    <span aria-hidden="true" className={cn("rs-art", className)}>
      <BrandIllustration name={name} />
    </span>
  );
}

/**
 * A document's cover. `height` is the board's box height (px); `children` sits on top (the
 * featured playbook's large words and its week strip).
 */
export function Cover({
  cover,
  height,
  className,
  label = true,
  title = false,
  children,
}: {
  cover: LibraryCover | undefined;
  height?: number;
  className?: string;
  /** Draw the small label in the corner. */
  label?: boolean;
  /** Draw the cover's large words (the featured playbook only). */
  title?: boolean;
  children?: ReactNode;
}) {
  const tone = cover?.tone ?? "lime";
  const style = height ? ({ ["--ch" as string]: `${height}px` } as CSSProperties) : undefined;
  return (
    <div
      aria-hidden="true"
      className={cn("rs-cov", `rs-${tone}`, tone === "night" && "dark", className)}
      style={style}
    >
      {tone === "tray" && cover?.shot ? (
        <Picture shot={cover.shot} />
      ) : (
        <Art name={cover?.art ?? "news-feed"} />
      )}
      {title && cover?.coverTitle ? (
        <span className="rs-covt">
          <Marked mark={cover.coverMark} title={cover.coverTitle} />
        </span>
      ) : null}
      {children}
      {label && cover?.label ? <span className="rs-cat">{cover.label}</span> : null}
      <Bars size="sm" />
    </div>
  );
}

/**
 * A screen at real size in the calm browser frame, cut by its box. `width` is the frame's width
 * on the board (px), `x` / `y` where it starts in the box; the box's height comes from the CSS.
 */
export function CutShot({
  shot,
  width,
  x = 24,
  y = 24,
  className,
  style,
}: {
  shot: ProductShot;
  width: number;
  x?: number;
  y?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={cn("rs-cut", className)}
      style={
        {
          ["--fw" as string]: `${width}px`,
          ["--fx" as string]: `${x}px`,
          ["--fy" as string]: `${y}px`,
          ...style,
        } as CSSProperties
      }
    >
      <Shot caption={false} flush={["r", "b"]} shot={shot} sizes={`${width}px`} />
    </div>
  );
}

/**
 * A whole screen in the calm frame, centred on a pad that fits it: never cut, never stretched and
 * never drawn larger than it was captured (the picture is three times its board size, so a
 * third of its width is the screen's own width); only made smaller to fit its column. Where the
 * CSS gives the pad a height (cards in a row, `.rs-rels`), the screen is made small enough to fit
 * inside it whole (`--far` is its aspect ratio).
 */
export function FitShot({ shot, className }: { shot: ProductShot; className?: string }) {
  const natural = Math.round(shot.width / 3);
  return (
    <div
      className={cn("rs-fit", className)}
      style={
        {
          ["--fw" as string]: `${natural}px`,
          ["--far" as string]: `${shot.width / shot.height}`,
        } as CSSProperties
      }
    >
      <Shot caption={false} shot={shot} sizes={`${natural}px`} />
    </div>
  );
}
