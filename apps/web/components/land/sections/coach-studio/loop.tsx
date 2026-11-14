import { Pause, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { CSSProperties } from "react";

import type { ProductShot } from "@/lib/marketing/content";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

/** The picture of a frame: the image uploaded in Sanity, else the shot shipped with the site. */
function frameSrc(f: ProductShot) {
  const sanity = f.image?.asset ? urlFor(f.image).url() : null;
  return { src: sanity ?? f.src, loader: sanity ? sanityLoader : undefined };
}

/**
 * The frames of a loop, stacked: the first is the still (it carries the alt text for the whole
 * loop), the others sit on top and fade in at their turn (`cs-show-<n>` in coach-studio.css,
 * opacity only). Under reduced motion only the first shows. Pause through `PauseSwitch` in the same
 * `.cs-loop` box.
 */
export function LoopFrames({
  frames,
  seconds = 4,
  sizes,
  priority,
  className,
}: {
  frames: readonly ProductShot[];
  seconds?: number;
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  const [first, ...rest] = frames;
  if (!first) return null;
  const n = frames.length;
  const a = frameSrc(first);
  return (
    <div className={cn("cs-frames", className)}>
      <Image
        alt={first.image?.alt || first.alt}
        height={first.height}
        loader={a.loader}
        priority={priority}
        sizes={sizes}
        src={a.src}
        width={first.width}
      />
      {rest.map((f, i) => {
        const p = frameSrc(f);
        // Frame i + 1 shows during [i + 1, i + 2) × seconds of the cycle: start it that far behind.
        const style: CSSProperties = {
          animationDuration: `${n * seconds}s`,
          animationDelay: `${-(n - (i + 1)) * seconds}s`,
        };
        return (
          <Image
            key={f.src}
            alt=""
            aria-hidden="true"
            className="cs-f"
            data-i={i + 1}
            data-n={n}
            height={f.height}
            loader={p.loader}
            sizes={sizes}
            src={p.src}
            style={style}
            width={f.width}
          />
        );
      })}
    </div>
  );
}

/**
 * The loop's pause switch: a real checkbox (keyboard and screen reader ready) dressed as a small
 * button; checked pauses every loop in the same `.cs-loop` box (CSS `:has`). Hidden under reduced
 * motion, where nothing moves.
 */
export function PauseSwitch({
  pause,
  play,
  className,
}: {
  pause: string;
  play: string;
  className?: string;
}) {
  return (
    <label className={cn("cs-pause", className)}>
      <input className="sr-only" type="checkbox" />
      <span aria-hidden="true" className="cs-pause-on">
        <Pause />
        {pause}
      </span>
      <span aria-hidden="true" className="cs-pause-off">
        <Play />
        {play}
      </span>
      <span className="sr-only">{pause}</span>
    </label>
  );
}

/** The switch and the loop's one-line note, in a row under the picture. */
export function LoopFoot({
  pause,
  play,
  note,
  className,
}: {
  pause: string;
  play: string;
  note?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <PauseSwitch pause={pause} play={play} />
      {note ? <p className="ld-fine m-0">{note}</p> : null}
    </div>
  );
}
