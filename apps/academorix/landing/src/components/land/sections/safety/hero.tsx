import { ShieldCheck } from "@gravity-ui/icons";
import type { CSSProperties } from "react";

import type { SafetyHeroSection } from "@/src/constants/marketing/content";

import { Eyebrow, Marked, More, Title } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
import { Land, motion, PRESS, Wipe } from "#components/land/kit/motion";
import type { SectionProps } from "../types";
import { SafetyShot } from "./parts";

/**
 * `safetyHero` — the night hero of `/safety` (board LandSafetyPageP1): the page title beside the
 * family app's pickup code (the zoomed phone, the code lifted in front of it), then one session as
 * a guardian follows it (arrived, checked in, running, ended, picked up). The hero's actions follow
 * the board: the trust centre as the ghost button and a quiet link down to pickup; the page's one
 * lime action ("Book a demo") is the closing band's.
 *
 * Motion (ACA-2302, the module heroes' entrances, from the first paint): the headline lands, the
 * actions rise 60 ms apart, the phone wipes in behind the speed bars and the pickup code is lifted
 * in front of it, the five steps rise in order; then, while the hero is in view, the lime line runs
 * through the steps as the session moves on (a live moment; settled, every step is lime). Reduced
 * motion shows the settled hero. The pickup code card's switch answers a press (kit/live-frame).
 */
export function SafetyHero({ section, site }: SectionProps<SafetyHeroSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero dark ld-band" id={id}>
      <div className="ld-wrap relative flex flex-col gap-12 min-[900px]:gap-14">
        <div className="grid items-center gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col items-start gap-6">
            <div className="flex flex-wrap items-center gap-3">
              {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              {section.badge ? (
                <span className="ld-st">
                  <ShieldCheck aria-hidden="true" />
                  {section.badge}
                </span>
              ) : null}
            </div>
            <Title as="h1" id={`${id}-heading`} size="display">
              <Land>
                <Marked mark={section.titleMark} title={section.title} />
              </Land>
            </Title>
            <p className="ld-lead text-muted">{section.body}</p>
            {section.ctas?.length ? (
              <div
                className="ld-actions"
                {...motion("stagger")}
                style={{ "--mo-delay": "200ms" } as CSSProperties}
              >
                {section.ctas.map((c) =>
                  c.variant === "tertiary" ? (
                    <More key={c.href + c.label} href={c.href}>
                      {c.label}
                    </More>
                  ) : (
                    <Cta
                      key={c.href + c.label}
                      className={PRESS}
                      href={c.href}
                      size="lg"
                      variant={c.variant === "primary" ? "primary" : "secondary"}
                    >
                      {c.label}
                    </Cta>
                  ),
                )}
              </div>
            ) : null}
            {section.note ? (
              <p className="ld-small flex items-start gap-2 text-muted">
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 flex-none text-mark" />
                {section.note}
              </p>
            ) : null}
          </div>
          <Wipe bg="var(--background)" className="sf-hero-media min-w-0" delay={160}>
            <SafetyShot
              className="sf-hero-shot"
              lift={section.lift}
              liftSide="start"
              liftWidth={section.liftWidth}
              priority
              settings={site.settings}
              shot={section.shot}
              width={360}
            />
          </Wipe>
        </div>
        <div className="flex flex-col gap-4">
          {section.stepsLabel ? (
            <h2 className="ld-label" id={`${id}-steps`}>
              {section.stepsLabel}
            </h2>
          ) : null}
          <ol
            aria-labelledby={section.stepsLabel ? `${id}-steps` : undefined}
            className="sf-steps grid gap-4 min-[600px]:grid-cols-3 min-[900px]:grid-cols-5"
            {...motion("stagger", "live")}
            style={{ "--mo-delay": "320ms", "--live-dur": "6s" } as CSSProperties}
          >
            {section.steps.map((s, i) => (
              <li
                key={s.time + s.label}
                className="relative flex min-w-0 gap-4 border-s-2 border-mark py-1 ps-4 min-[600px]:flex-col min-[600px]:gap-2 min-[600px]:border-s-0 min-[600px]:border-t-2 min-[600px]:border-separator min-[600px]:py-0 min-[600px]:ps-0 min-[600px]:pt-4"
              >
                {/* the session's progress line over the step's top rule (lime when settled) */}
                <span
                  aria-hidden="true"
                  className="sf-step-line"
                  data-live-fx="fill"
                  style={{ "--at": `${(i * 0.7).toFixed(1)}s` } as CSSProperties}
                />
                <span className="ld-stat-v w-20 flex-none text-[28px]! min-[600px]:w-auto min-[600px]:text-[32px]!">
                  {s.time}
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="ld-h4">{s.label}</span>
                  <span className="ld-small text-muted">{s.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          {section.caption ? <p className="ld-fine">{section.caption}</p> : null}
        </div>
      </div>
    </section>
  );
}
