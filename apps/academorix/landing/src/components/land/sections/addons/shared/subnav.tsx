"use client";

/**
 * The page navigation of an add-on page (board LandAddOnDetailP2, "the page navigation on
 * scroll"): the add-on's name, Overview, What you need, Pricing, Questions and the one action. It
 * lies under the header and takes its place once the hero's own action has scrolled away; until
 * then it is out of the way (translated up, hidden from the tab order and screen readers) and
 * takes no space, so nothing shifts. Built from the product bar's classes (`.lk-pbar`, land.css)
 * and mounted by the hero shell, not by the site shell.
 *
 * One IntersectionObserver on the hero's action row decides when it shows; the top stack's line
 * watch (shell/top-stack.tsx) reads which section is current. The action is the page's lime one; on
 * a Coming add-on it is the "Tell me when it is ready" button, and Pricing is left out (a Coming
 * add-on page has no price table). It is the page's sub-nav in the top stack (ui.md, "The landing's
 * top stack"; ACA-2449): it pins under the banner and header and slides up into their place when
 * they hide, takes the stack's glass and tone, a press scrolls to its section without moving the
 * header (shell/section-scroll.ts), and its action shows only while the header is hidden (land.css
 * `.lk-pbar-cta`).
 */
import { cn } from "@heroui/styles";
import { useEffect, useRef, useState, type MouseEvent } from "react";

import type { AoSubnav } from "@/src/constants/marketing/content";

import { Cta } from "../../../kit/cta";
import { NAV_SCROLL_END, navScrolling, onSectionLink } from "../../../shell/section-scroll";
import { useLineWatch, useStackTone } from "../../../shell/top-stack";
import { STACK_EVENT, barRoom, pillGap, stackLine } from "../../../shell/top-stack-state";
import { useAfterChange } from "../../../util/use-after-change";
import { AddOnNotifyOpen } from "./notify";

/** The anchors the bar links to, in page order. */
const TOPICS = ["need", "pricing", "faq"] as const;
/** The scroll-spy's line sits this far under the bars' foot (px). */
const SPY_SLACK = 24;

export function AddOnSubnav({
  words,
  action,
  notifyLabel,
  priced = true,
}: {
  words: AoSubnav;
  /** False on a Coming add-on: its page has no price table, so the bar has no Pricing topic. */
  priced?: boolean;
  /** The live add-on's one lime action. */
  action?: { label: string; href: string };
  /** A Coming add-on: the label of the button that opens the notify dialog. */
  notifyLabel?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  // The section under the stack decides Paper or Night (shell/top-stack.tsx, as for the header).
  // The bar lives inside the hero, which may be a Night stage, so it always carries an explicit
  // tone class: it resets the hero's tokens and the labels never read dark on dark.
  const tone = useStackTone();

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

  // Showing or going moves where the visible bars end: the stack's watchers read it again.
  useAfterChange(shown, () => window.dispatchEvent(new Event(STACK_EVENT)));

  // The current topic: the last section whose top has passed under the visible bars, read when a
  // section crosses the line where they end (useLineWatch follows the stack as the header hides).
  const spy = useRef<() => void>(() => {});
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      // a press has lit its topic already; the sections passed on the way never light
      if (navScrolling()) return;
      const line = stackLine() + SPY_SLACK;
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
    spy.current = onScroll;
    read();
    window.addEventListener("resize", onScroll);
    window.addEventListener(NAV_SCROLL_END, onScroll);
    window.addEventListener(STACK_EVENT, onScroll);
    return () => {
      spy.current = () => {};
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener(NAV_SCROLL_END, onScroll);
      window.removeEventListener(STACK_EVENT, onScroll);
    };
  }, []);
  useLineWatch(
    TOPICS.join(" "),
    () =>
      TOPICS.map((a) => document.getElementById(a)).filter((el): el is HTMLElement => el !== null),
    () => spy.current(),
    SPY_SLACK,
  );

  // A press scrolls to its section and lights that topic at once.
  const onSection = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    const bar = nav.current;
    // the pill's room: its height and the gap above and below it (ACA-2939)
    if (onSectionLink(e, id, bar ? barRoom(bar.offsetHeight, pillGap(bar)) : 72))
      setCurrent(TOPICS.includes(id as (typeof TOPICS)[number]) ? id : null);
  };

  const allTopics: { id: (typeof TOPICS)[number]; label: string }[] = [
    { id: "need", label: words.need },
    { id: "pricing", label: words.pricing },
    { id: "faq", label: words.questions },
  ];
  const topics = priced ? allTopics : allTopics.filter((t) => t.id !== "pricing");

  return (
    <nav
      ref={nav}
      aria-label={words.label}
      aria-hidden={shown ? undefined : true}
      className={cn(
        "lk-pbar ld-glass is-stuck ao-subnav",
        shown && (tone && tone !== "light" ? "dark" : "light"),
      )}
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
              onClick={(e) => onSection(e, "overview")}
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
                onClick={(e) => onSection(e, t.id)}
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
