"use client";

import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useId, useRef, useState, type KeyboardEvent } from "react";

import type { PersonaHeroSection } from "@/lib/marketing/content";

import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../../site/site-copy";
import { CtaLink } from "../cta-link";
import { Display, Eyebrow } from "../display";
import { AthleteScreen, CoachScreen, FamilyScreen, Phone } from "../phone";
import { MarkedTitle } from "../sections/shell";
import { SpeedBar } from "../speed-bar";
import {
  ConsoleFinance,
  ConsoleFrame,
  ConsoleOverview,
  ConsoleProgress,
  ConsoleSchedule,
  OwnerScreen,
} from "./mockups";
import { useTx } from "@/components/site/use-tx";

const PHONES = {
  coach: CoachScreen,
  family: FamilyScreen,
  athlete: AthleteScreen,
  owner: OwnerScreen,
};
const CONSOLES = {
  overview: ConsoleOverview,
  schedule: ConsoleSchedule,
  finance: ConsoleFinance,
  progress: ConsoleProgress,
};

/**
 * Home hero with a persona switcher (ARIA tabs, arrow-key roving focus). Choosing Owner,
 * Coach, Family or Athlete swaps the headline points and the phone + console mockups.
 */
export function PersonaHero({ section }: { section: PersonaHeroSection }) {
  const tx = useTx();
  const labels = useSiteCopy().settings.labels.common;
  const [index, setIndex] = useState(0);
  const reduce = useReducedMotion();
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const persona = section.personas[index]!;
  const PhoneScreen = PHONES[persona.phone];
  const ConsoleScreen = CONSOLES[persona.console];
  const id = section.anchor ?? section._key;

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = section.personas.length;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    let next = index;
    if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) next = (index + 1) % n;
    else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) next = (index - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    setIndex(next);
    tabs.current[next]?.focus();
  };

  const swap = {
    initial: { opacity: 0, y: reduce ? 0 : 12 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: reduce ? 0 : -8 },
    transition: { duration: reduce ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] as const },
  };

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="dark relative overflow-hidden bg-background px-4 pt-12 pb-16 text-foreground sm:px-6 md:pt-16 md:pb-20 lg:px-10"
      id={id}
    >
      {/* Brand slash field under the hero grid, fading out towards the fold. */}
      <div
        aria-hidden
        className="brand-pattern-slash-field brand-pattern-fade-down pointer-events-none absolute inset-0 opacity-60"
      />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1fr_1.1fr]">
        <div className="flex flex-col gap-7">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <div className="flex gap-4 sm:gap-6">
            <SpeedBar className="w-3 sm:w-5" />
            <Display as="h1" id={`${id}-heading`} size="xl">
              <MarkedTitle mark={section.titleMark} title={section.title} />
            </Display>
          </div>
          <p className="type-body-lg max-w-[60ch] text-muted">{section.body}</p>
          <div className="flex flex-wrap gap-3">
            {section.ctas.map((c) => (
              <CtaLink key={c.label} href={c.href} size="lg" variant={c.variant ?? "primary"}>
                {c.label}
              </CtaLink>
            ))}
          </div>

          <div className="flex flex-col gap-4 rounded-[6px] bg-surface p-4 sm:p-5">
            <p className="type-label text-muted" id={`${base}-label`}>
              {tx("See it as")}
            </p>
            <div
              aria-labelledby={`${base}-label`}
              className="grid grid-cols-2 gap-1 rounded-(--radius) bg-surface-secondary p-1 min-[480px]:grid-cols-4"
              role="tablist"
              onKeyDown={onKey}
            >
              {section.personas.map((p, i) => (
                <button
                  key={p.key}
                  ref={(el) => {
                    tabs.current[i] = el;
                  }}
                  aria-controls={`${base}-panel`}
                  aria-selected={i === index}
                  className={cn(
                    "h-10 rounded-[3px] px-3 text-sm font-semibold transition-colors duration-(--motion-instant) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                    i === index
                      ? "bg-background text-foreground shadow-(--surface-shadow)"
                      : "text-muted hover:text-foreground",
                  )}
                  id={`${base}-tab-${i}`}
                  role="tab"
                  tabIndex={i === index ? 0 : -1}
                  type="button"
                  onClick={() => setIndex(i)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div
              aria-labelledby={`${base}-tab-${index}`}
              className="min-h-[148px]"
              id={`${base}-panel`}
              role="tabpanel"
            >
              <AnimatePresence initial={false} mode="wait">
                <motion.div key={persona.key} {...swap} className="flex flex-col gap-2">
                  <p className="type-h3">{persona.headline}</p>
                  <ul className="flex flex-col gap-1.5 text-sm text-muted">
                    {persona.points.map((pt) => (
                      <li key={pt} className="flex gap-2">
                        <span
                          aria-hidden
                          className="mt-2 h-1 w-2.5 shrink-0 bg-mark [transform:skewX(var(--lean))]"
                        />
                        {pt}
                      </li>
                    ))}
                  </ul>
                  <Link
                    className="mt-1 inline-flex items-center gap-1.5 self-start rounded-(--radius) text-sm font-semibold text-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    href={persona.href}
                  >
                    {tx("Academorix for {role}s", { role: persona.label.toLowerCase() })}
                    <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
                  </Link>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>

        <div className="relative flex min-h-[560px] items-center justify-center">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.div
              key={`console-${persona.key}`}
              {...swap}
              className="light absolute inset-x-0 top-6 hidden sm:block lg:end-auto lg:w-[92%]"
            >
              <ConsoleFrame label={fill(labels.consoleView, { label: persona.label })}>
                <ConsoleScreen />
              </ConsoleFrame>
            </motion.div>
          </AnimatePresence>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.div
              key={`phone-${persona.key}`}
              {...swap}
              className="relative sm:ms-auto sm:translate-y-16 lg:me-[-8px]"
            >
              <Phone
                className="light rotate-[-3deg] max-[400px]:w-[240px]"
                label={fill(labels.appView, { label: persona.label })}
              >
                <PhoneScreen />
              </Phone>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
