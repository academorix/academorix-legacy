/**
 * `aiJourney` — the chapters of Academorix AI, followed through one academy's evening and the days
 * after. The words (chapters, steps, their numbered lines) are rendered here on the server; the
 * scroll-linked rail and stage are a client island around them (`JourneyShell`).
 */
import type { AiJourneySection } from "@/lib/marketing/content/schema/land/ai";

import { Marked, Status } from "../../kit/base";
import type { SectionProps } from "../types";
import { JourneyShell, type JourneyMeta } from "./journey-shell";
import { aiFigures, fillAi } from "./tokens";

/** The match video the vision chapter reads (a library photo of the fictional cast). */
const MATCH_PHOTO = "/photos/img-008.webp";

export function AiJourney({ section, site }: SectionProps<AiJourneySection>) {
  const figures = aiFigures();
  const fill = (s: string) => fillAi(s, figures, site.locale);
  const stageText = Object.fromEntries(section.stage.map((s) => [s.key, fill(s.text)]));
  const meta: JourneyMeta[] = section.chapters.map((ch) => ({
    anchor: ch.anchor,
    number: ch.number,
    label: ch.label,
    time: ch.time,
    steps: ch.steps.map((st) => ({ label: st.label, scene: st.scene })),
  }));
  const status = (s: "shipped" | "beta" | "coming" | undefined) =>
    s && s !== "shipped" && section.statusWords ? (
      <Status kind={s}>{section.statusWords[s]}</Status>
    ) : null;

  return (
    <div className="ld-sec aj">
      <div className="ld-wrap">
        <JourneyShell
          chapterLabel={section.chapterLabel}
          chapters={meta}
          credits={figures.credits}
          photoSrc={MATCH_PHOTO}
          railLabel={section.railLabel}
          stageText={stageText}
        >
          {section.chapters.map((ch, ci) => (
            <section
              key={ch.anchor}
              aria-labelledby={`${ch.anchor}-title`}
              className="aj-chapter"
              id={ch.anchor}
              tabIndex={-1}
            >
              <header className="aj-chapter-head" data-aj={`${ci}:-1`}>
                <p className="aj-meta">
                  <span className="sr-only">{section.chapterLabel} </span>
                  <span dir="ltr">{ch.number}</span>
                  <span aria-hidden="true" className="aj-meta-sep" />
                  {ch.time}
                </p>
                <h2 className="ld-h2" id={`${ch.anchor}-title`}>
                  <Marked mark={ch.titleMark} title={ch.title} />
                </h2>
                {status(ch.status)}
                <p className="ld-lead text-muted">{fill(ch.lede)}</p>
              </header>
              {ch.steps.map((st, si) => {
                const sid = `${ch.anchor}-${si + 1}`;
                return (
                  <article
                    key={st.scene}
                    aria-labelledby={`${sid}-title`}
                    className="aj-step"
                    data-aj={`${ci}:${si}`}
                    id={sid}
                    tabIndex={-1}
                  >
                    <p className="aj-meta">
                      <span className="sr-only">{section.stepLabel} </span>
                      <span dir="ltr">{`${Number(ch.number)}.${si + 1}`}</span>
                      <span aria-hidden="true" className="aj-meta-sep" />
                      {st.label}
                    </p>
                    <h3 className="ld-h3" id={`${sid}-title`}>
                      {st.title}
                    </h3>
                    {status(st.status)}
                    <p className="aj-body">{fill(st.body)}</p>
                    {st.specs?.length ? (
                      <div className="aj-specs">
                        <p className="aj-specs-h">{section.specsLabel}</p>
                        <ol>
                          {st.specs.map((s, k) => (
                            <li key={s}>
                              <span aria-hidden="true" className="aj-code" dir="ltr">
                                {String(k + 1).padStart(2, "0")}
                              </span>
                              <span>{fill(s)}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </section>
          ))}
        </JourneyShell>
      </div>
    </div>
  );
}
