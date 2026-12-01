/**
 * `verifyHero` — the opening of "How academies are verified" (design "Academy Verification Marks",
 * section 1): the title with its marked word, the lead, two actions, the four marks with their
 * names, and an example academy card that carries the Verified academy mark and the day it was last
 * checked. The card plays once on load (CSS, `vf-hero-play`): it lands, the shield lands after it
 * and the date chip wipes in; under reduced motion it rests at its final frame. The three green bars
 * of the earlier page are gone.
 */
import type { CSSProperties } from "react";

import type { VerifyHeroSection } from "@/src/constants/marketing/content";

import { Eyebrow, Status, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import type { SectionProps } from "../types";
import { MarkName, VerifyMark } from "./mark";

/** The example academy's crest: a shield on the lime with a letter, drawn from tokens. */
export function Crest({ size = 44 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="vf-crest"
      style={{ inlineSize: size, blockSize: (size * 40) / 36 } as CSSProperties}
      viewBox="0 0 36 40"
    >
      <path className="vf-crest-bg" d="M2 2h32v20c0 9-7 14-16 17C9 36 2 31 2 22z" />
      <path className="vf-crest-fg" d="M12 28l6-17 6 17h-4l-2-6-2 6z" />
    </svg>
  );
}

export function VerifyHero({ section }: SectionProps<VerifyHeroSection>) {
  const id = section.anchor ?? section._key;
  const ex = section.example;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero vf-hero" id={id}>
      <div className="ld-wrap vf-hero-grid">
        <div className="vf-hero-copy">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="hero">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.primary || section.secondary ? (
            <Actions>
              {section.primary ? (
                <Cta href={section.primary.href} size="lg" variant="primary">
                  {section.primary.label}
                </Cta>
              ) : null}
              {section.secondary ? (
                <Cta href={section.secondary.href} size="lg" variant="secondary">
                  {section.secondary.label}
                </Cta>
              ) : null}
            </Actions>
          ) : null}
          <ul aria-label={section.marksLabel} className="vf-markrow">
            {section.marks.map((m) => (
              <li key={m.kind}>
                <MarkName kind={m.kind} name={m.name} />
              </li>
            ))}
          </ul>
        </div>
        <div aria-label={ex.label} className="vf-hero-stage" role="img">
          <span aria-hidden="true" className="vf-slash" />
          <span aria-hidden="true" className="vf-slash two" />
          <div aria-hidden="true" className="vf-acard vf-hero-play">
            <div className="vf-acard-top">
              <Crest />
              <div className="min-w-0">
                <p className="vf-acard-name">{ex.name}</p>
                <p className="ld-small text-muted">{ex.place}</p>
              </div>
            </div>
            <div className="vf-bigmark">
              <span className="vf-bigmark-shield">
                <VerifyMark kind="academy" size={72} />
              </span>
              <div className="flex min-w-0 flex-col items-start gap-2">
                <strong className="vf-bigmark-name">{ex.mark}</strong>
                <span className="vf-date">
                  <Status kind="ok">{ex.date}</Status>
                </span>
              </div>
            </div>
            <span className="vf-sample">{ex.sample}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
