"use client";

import { cn } from "@heroui/styles";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTx } from "@/components/site/use-tx";

export interface PhoneSlide {
  key: string;
  title: string;
  caption: string;
  phone: ReactNode;
}

/**
 * Below 768px: a CSS scroll-snap carousel — the next phone peeks in at the edge, dots show
 * and select the active slide, swipe and ←/→ both work. From 768px up: a plain row.
 * No carousel library; smooth scrolling respects reduced motion.
 */
export function PhoneCarousel({ slides, label }: { slides: PhoneSlide[]; label: string }) {
  const tx = useTx();
  const track = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const items = Array.from(el.children) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio >= 0.6)
            setActive(items.indexOf(e.target as HTMLElement));
        }
      },
      { root: el, threshold: [0.6] },
    );
    items.forEach((i) => io.observe(i));
    return () => io.disconnect();
  }, []);

  const go = (i: number) => {
    const el = track.current;
    const item = el?.children[i] as HTMLElement | undefined;
    if (!el || !item) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({
      left: item.offsetLeft - el.offsetLeft - (el.clientWidth - item.clientWidth) / 2,
      behavior: reduce ? "auto" : "smooth",
    });
    setActive(i);
  };

  const onKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) {
      e.preventDefault();
      go(Math.min(slides.length - 1, active + 1));
    } else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) {
      e.preventDefault();
      go(Math.max(0, active - 1));
    }
  };

  return (
    <div
      aria-label={label}
      aria-roledescription="carousel"
      className="flex flex-col gap-5"
      role="region"
    >
      <ul
        ref={track}
        aria-label={tx("{label}: use arrow keys to move between screens", { label })}
        className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-4 px-4 pb-2 [scrollbar-width:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:mx-0 md:grid md:grid-cols-3 md:gap-6 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden"
        tabIndex={0}
        onKeyDown={onKey}
      >
        {slides.map((s, i) => (
          <li
            key={s.key}
            aria-label={tx("{n} of {total}: {title}", {
              n: i + 1,
              total: slides.length,
              title: s.title,
            })}
            aria-roledescription="slide"
            className="flex w-[78%] shrink-0 snap-center flex-col items-center gap-4 md:w-auto"
          >
            {s.phone}
            <div className="text-center">
              <p className="type-h3">{s.title}</p>
              <p className="text-sm text-muted">{s.caption}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex justify-center gap-2 md:hidden">
        {slides.map((s, i) => (
          <button
            key={s.key}
            aria-current={i === active ? "true" : undefined}
            aria-label={tx("Show {title}", { title: s.title })}
            className="flex size-6 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            type="button"
            onClick={() => go(i)}
          >
            <span
              className={cn(
                "h-2 rounded-full transition-all duration-(--motion-quick) motion-reduce:transition-none",
                i === active ? "w-6 bg-mark" : "w-2 bg-foreground/30",
              )}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
