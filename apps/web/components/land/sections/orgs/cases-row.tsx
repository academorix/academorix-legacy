"use client";

/**
 * The sample stories' row: a list that scrolls sideways with snap points, and on wide screens a
 * previous and a next button that move it by one card. A button is disabled (50 %, no hover) at
 * its end of the row. The server draws the first state (previous disabled); the client only
 * updates which button is usable, so nothing changes size.
 */
import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export function CasesRow({
  head,
  previous,
  next,
  listLabel,
  children,
}: {
  head: ReactNode;
  previous: string;
  next: string;
  listLabel: string;
  children: ReactNode;
}) {
  const row = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    // scrollLeft is negative in right-to-left: compare its size with the room to scroll.
    const left = Math.abs(el.scrollLeft);
    const room = el.scrollWidth - el.clientWidth;
    setEdge({ start: left <= 2, end: left >= room - 2 });
  }, []);

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  const move = (dir: 1 | -1) => {
    const el = row.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>(":scope > li");
    const gap = Number.parseFloat(getComputedStyle(el).columnGap) || 0;
    const step = (card?.offsetWidth ?? el.clientWidth) + gap;
    const rtl = getComputedStyle(el).direction === "rtl";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * step * (rtl ? -1 : 1), behavior: reduce ? "auto" : "smooth" });
  };

  const navBtn =
    "size-10 min-w-10 rounded-full shadow-[inset_0_0_0_1px_var(--border)] active:scale-[0.97] motion-reduce:active:scale-100";

  return (
    <>
      <div className="en-cases-h">
        {head}
        <div className="en-nav">
          <Tooltip delay={400}>
            <Button
              isIconOnly
              aria-label={previous}
              className={navBtn}
              isDisabled={edge.start}
              variant="ghost"
              onPress={() => move(-1)}
            >
              <ArrowLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            </Button>
            <Tooltip.Content>{previous}</Tooltip.Content>
          </Tooltip>
          <Tooltip delay={400}>
            <Button
              isIconOnly
              aria-label={next}
              className={navBtn}
              isDisabled={edge.end}
              variant="ghost"
              onPress={() => move(1)}
            >
              <ArrowRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
            </Button>
            <Tooltip.Content>{next}</Tooltip.Content>
          </Tooltip>
        </div>
      </div>
      {/* a scrolling region a keyboard can reach: arrows scroll it once it has focus */}
      <ul
        ref={row}
        aria-label={listLabel}
        className="en-cases focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        tabIndex={0}
      >
        {Children.map(children, (child) => (
          <li>{child}</li>
        ))}
      </ul>
    </>
  );
}
