import { ShieldCheck } from "@gravity-ui/icons";

import type { SafetyHeroSection } from "@/lib/marketing/content";

import { Eyebrow, More, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import type { SectionProps } from "../types";
import { SafetyShot } from "./parts";

/**
 * `safetyHero` — the night hero of `/safety` (board LandSafetyPageP1): the page title beside the
 * family app's pickup code (the zoomed phone, the code lifted in front of it), then one session as
 * a guardian follows it (arrived, checked in, running, ended, picked up). The hero's actions follow
 * the board: the trust centre as the ghost button and a quiet link down to pickup; the page's one
 * lime action ("Book a demo") is the closing band's.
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
            <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
              {section.title}
            </Title>
            <p className="ld-lead text-muted">{section.body}</p>
            {section.ctas?.length ? (
              <Actions>
                {section.ctas.map((c) =>
                  c.variant === "tertiary" ? (
                    <More key={c.href + c.label} href={c.href}>
                      {c.label}
                    </More>
                  ) : (
                    <Cta
                      key={c.href + c.label}
                      href={c.href}
                      size="lg"
                      variant={c.variant === "primary" ? "primary" : "secondary"}
                    >
                      {c.label}
                    </Cta>
                  ),
                )}
              </Actions>
            ) : null}
            {section.note ? (
              <p className="ld-small flex items-start gap-2 text-muted">
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 flex-none text-mark" />
                {section.note}
              </p>
            ) : null}
          </div>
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
        </div>
        <div className="flex flex-col gap-4">
          {section.stepsLabel ? (
            <h2 className="ld-label" id={`${id}-steps`}>
              {section.stepsLabel}
            </h2>
          ) : null}
          <ol
            aria-labelledby={section.stepsLabel ? `${id}-steps` : undefined}
            className="grid gap-4 min-[600px]:grid-cols-3 min-[900px]:grid-cols-5"
          >
            {section.steps.map((s) => (
              <li
                key={s.time + s.label}
                className="flex min-w-0 gap-4 border-s-2 border-mark py-1 ps-4 min-[600px]:flex-col min-[600px]:gap-2 min-[600px]:border-s-0 min-[600px]:border-t-2 min-[600px]:py-0 min-[600px]:ps-0 min-[600px]:pt-4"
              >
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
