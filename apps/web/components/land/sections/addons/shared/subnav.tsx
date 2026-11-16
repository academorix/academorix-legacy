"use client";

/**
 * The page navigation of an add-on page (board LandAddOnDetailP2, "the page navigation on
 * scroll"): the add-on's name, Overview, What you need, Pricing, Questions and the one action. It
 * lies under the header and takes its place once the hero's own action has scrolled away; until
 * then it is out of the way (translated up, hidden from the tab order and screen readers) and
 * takes no space, so nothing shifts. Built from the product bar's classes (`.lk-pbar`, land.css)
 * and mounted by the hero shell, not by the site shell.
 *
 * One IntersectionObserver on the hero's action row decides when it shows; a second reads which
 * section is current. The action is the page's lime one (`data-volt`, so the header's own action
 * steps down while this bar shows); on a Coming add-on it is the "Tell me when it is ready" button.
 */
import { cn } from "@heroui/styles";
import { useEffect, useRef, useState } from "react";

import type { AoSubnav } from "@/lib/marketing/content";

import { Cta } from "../../../kit/cta";
import { useStageTone } from "../../../shell/stage-tone";
import { AddOnNotifyOpen } from "./notify";

/** The anchors the bar links to, in page order. */
const TOPICS = ["need", "pricing", "faq"] as const;

export function AddOnSubnav({
  words,
  action,
  notifyLabel,
}: {
  words: AoSubnav;
  /** The live add-on's one lime action. */
  action?: { label: string; href: string };
  /** A Coming add-on: the label of the button that opens the notify dialog. */
  notifyLabel?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  // The stage under the bar decides Paper or Night (shell/stage-tone.ts, as the header does). The
  // bar lives inside the hero, which may be a Night stage, so with no stage found it is Paper: an
  // explicit tone class resets the hero's tokens and the labels never read dark on dark.
  const tone = useStageTone(nav, shown);

  // Shown once the hero's action row is above the top of the window.
  useEffect(() => {
    const row = document.querySelector("[data-ao-action]");
    if (!row) return;
    const io = new IntersectionObserver(([e]) => {
      if (e) setShown(!e.isIntersecting && e.boundingClientRect.bottom < 0);
    });
    io.observe(row);
    return () => io.disconnect();
  }, []);

  // The current topic: the last section whose top has passed under the header and this bar.
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = 72 + 56 + 24;
      let hit: string | null = null;
      for (const a of TOPICS) {
        const el = document.getElementById(a);
        if (el && el.getBoundingClientRect().top <= line) hit = a;
      }
      setCurrent(hit);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const topics: { id: (typeof TOPICS)[number]; label: string }[] = [
    { id: "need", label: words.need },
    { id: "pricing", label: words.pricing },
    { id: "faq", label: words.questions },
  ];

  return (
    <nav
      ref={nav}
      aria-label={words.label}
      aria-hidden={shown ? undefined : true}
      className={cn("lk-pbar is-stuck ao-subnav", shown && (tone === "dark" ? "dark" : "light"))}
      data-shown={shown ? "" : undefined}
      // `inert` keeps the hidden bar out of the tab order until it shows.
      inert={shown ? undefined : true}
    >
      <div className="lk-pbar-in">
        <span className="lk-pbar-id">
          <span className="lk-pbar-name ao-subnav-name">{words.label}</span>
        </span>
        <ul className="lk-pbar-topics">
          <li>
            {/* states: styled by `.lk-pbar-t` in land.css (hover, pressed, focus, current) */}
            <a
              aria-current={current === null ? "location" : undefined}
              className="lk-pbar-t"
              href="#overview"
            >
              {words.overview}
            </a>
          </li>
          {topics.map((t) => (
            <li key={t.id}>
              {/* states: styled by `.lk-pbar-t` in land.css */}
              <a
                aria-current={current === t.id ? "location" : undefined}
                className="lk-pbar-t"
                href={`#${t.id}`}
              >
                {t.label}
              </a>
            </li>
          ))}
        </ul>
        {action ? (
          <Cta className="lk-pbar-cta ao-subnav-cta" href={action.href} size="sm">
            {action.label}
          </Cta>
        ) : notifyLabel ? (
          <AddOnNotifyOpen className="lk-pbar-cta ao-subnav-cta">{notifyLabel}</AddOnNotifyOpen>
        ) : null}
      </div>
    </nav>
  );
}
