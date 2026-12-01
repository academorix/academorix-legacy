"use client";

/**
 * The app page's gallery (ACA-2605; board AppsStoreApp; apps/academorix/docs/src/internal/standards/ui.md "App page parts"): a
 * scroller of frames, each with its caption, then "1 of 3 · drawn from the product, sample academy"
 * and the previous and next buttons.
 *
 * The server draws every frame (the poster, the fragments, the captured screenshots), so without
 * script the scroller still scrolls by touch, wheel or keyboard and every caption is there; the
 * buttons and the position follow the frame nearest the scroller's start edge, read on each scroll. A button moves to the neighbouring frame
 * with `scrollIntoView`, which follows the reading direction by itself (right to left too), smoothly
 * unless the person asked for reduced motion. Nothing is fetched and nothing is sent.
 */
import { ChevronLeft, ChevronRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useRef, useState, type ReactNode } from "react";

import { fill } from "@/src/constants/marketing/copy.constant";

export interface GalleryFrame {
  key: string;
  node: ReactNode;
  caption: string;
}

export function AppGallery({
  frames,
  label,
  position,
  drawn,
  previous,
  next,
}: {
  frames: readonly GalleryFrame[];
  /** The scroller's name for a screen reader: "Pictures of Own domain". */
  label: string;
  /** "{index} of {count}". */
  position: string;
  /** After the position: "drawn from the product, sample academy". */
  drawn: string;
  previous: string;
  next: string;
}) {
  const scroller = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);

  /** The frame nearest the scroller's start edge (the reading direction's), read on each scroll. */
  const onScroll = () => {
    const list = scroller.current;
    if (!list) return;
    const box = list.getBoundingClientRect();
    const rtl = getComputedStyle(list).direction === "rtl";
    let best = 0;
    let bestGap = Number.POSITIVE_INFINITY;
    Array.from(list.children).forEach((item, i) => {
      const r = item.getBoundingClientRect();
      // rtl-physical: the start edge is the right one in right to left, read from `direction`
      const gap = Math.abs(rtl ? box.right - r.right : r.left - box.left);
      if (gap < bestGap) {
        best = i;
        bestGap = gap;
      }
    });
    setIndex(best);
  };

  const go = (to: number) => {
    const list = scroller.current;
    const item = list?.children.item(Math.max(0, Math.min(frames.length - 1, to)));
    if (!item) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    item.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "nearest",
      inline: "start",
    });
  };

  if (frames.length === 0) return null;
  return (
    <div className="as-ap-gal">
      <ul aria-label={label} className="as-ap-gal-list" ref={scroller} onScroll={onScroll}>
        {frames.map((f) => (
          <li className="as-ap-gal-item" key={f.key}>
            <figure className="as-ap-gal-fig">
              <div className="as-ap-gal-frame">{f.node}</div>
              <figcaption className="as-ap-gal-cap">{f.caption}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <div className="as-ap-gal-foot">
        <p aria-live="polite" className="as-ap-gal-pos">
          {fill(position, { index: index + 1, count: frames.length })} · {drawn}
        </p>
        {frames.length > 1 ? (
          <span className="as-ap-gal-nav">
            <Button
              isIconOnly
              aria-label={previous}
              isDisabled={index === 0}
              size="sm"
              variant="secondary"
              onPress={() => go(index - 1)}
            >
              {/* rtl-physical: the chevron is mirrored for right to left by the class below */}
              <ChevronLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            </Button>
            <Button
              isIconOnly
              aria-label={next}
              isDisabled={index === frames.length - 1}
              size="sm"
              variant="secondary"
              onPress={() => go(index + 1)}
            >
              <ChevronRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            </Button>
          </span>
        ) : null}
      </div>
    </div>
  );
}
