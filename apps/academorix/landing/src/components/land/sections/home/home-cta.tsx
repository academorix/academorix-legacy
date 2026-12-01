import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { HomeCtaSection } from "@/src/constants/marketing/content";

import { Bars, Eyebrow, More, Title } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
import { MotionRuntime, WipeBars, motion } from "#components/land/kit/motion";
import type { SectionProps } from "../types";

/**
 * `homeCta` — the home's closing band: the kit's closing band (the generic `cta` section of
 * `../core.tsx`, board LandCtaBand) with its one motion (PAGE-TYPES 13, "Closing band"): the speed
 * bars sweep behind the headline when the band comes into view, once. Same words, same actions:
 * the page's one lime action leads ("Book a demo") and "Start free trial" is the flat secondary button,
 * never lime.
 */
export function HomeCta({ section }: SectionProps<HomeCtaSection>) {
  const id = section.anchor ?? section._key;
  const night = section.tone === "night";
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("lk-cta", night && "dark")}
      data-ld-lime-slab=""
      id={id}
    >
      <MotionRuntime />
      <Bars className="lk-cta-bars" size="sm" />
      <div className="ld-wrap lk-cta-grid">
        <div
          className="flex min-w-0 flex-col items-start gap-5"
          style={{ "--wipe-bg": "var(--volt)" } as CSSProperties}
          {...motion("wipe")}
        >
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          <WipeBars />
        </div>
        <div className="lk-cta-act">
          <Cta block href={section.primary.href} size="lg">
            {section.primary.label}
          </Cta>
          {section.secondary?.variant === "tertiary" ? (
            <More href={section.secondary.href}>{section.secondary.label}</More>
          ) : section.secondary ? (
            <Cta block href={section.secondary.href} size="lg" variant="secondary">
              {section.secondary.label}
            </Cta>
          ) : null}
          {section.fine ? <p className="ld-fine text-muted">{section.fine}</p> : null}
        </div>
      </div>
    </section>
  );
}
