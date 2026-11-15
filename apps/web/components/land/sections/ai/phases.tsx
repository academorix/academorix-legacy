/**
 * `aiPhases` — how it works (board LandAIPageP1, "Eight phases, from data in to data out"): an
 * index of the phases (links to each phase's card, and a last one to the questions) beside the
 * engine drawn as a stack of slanted layers on night, the highlighted phase lit; then a card per
 * phase with its number, its words and its numbered specification. The highlighted phase carries
 * the lime ring, as the board draws it. Server component; the drawing is decorative with its own
 * description.
 */
import { cn } from "@heroui/styles";

import type { AiPhasesSection } from "@/lib/marketing/content";

import { Section } from "../../kit/base";
import type { SectionProps } from "../types";

export function AiPhases({ section }: SectionProps<AiPhasesSection>) {
  const id = section.anchor ?? section._key;
  const lit = section.highlight ?? 0;
  const phaseId = (i: number) => `${id}-phase-${i + 1}`;
  return (
    <Section headSize="h1" section={section}>
      <div className="ai-engine">
        <div className="flex min-w-0 flex-col gap-6">
          <nav aria-label={section.indexLabel} className="ai-index">
            <ol className="flex flex-col gap-1 p-1.5">
              {section.phases.map((p, i) => (
                <li key={p.label}>
                  <a className={cn(i + 1 === lit && "is-lit")} href={`#${phaseId(i)}`}>
                    <b>{i + 1}</b>
                    {p.label}
                  </a>
                </li>
              ))}
              {section.more ? (
                <li>
                  <a href={section.more.href}>
                    <b>{section.phases.length + 1}</b>
                    {section.more.label}
                  </a>
                </li>
              ) : null}
            </ol>
          </nav>
          <div aria-label={section.stackAlt} className="ai-stack dark" role="img">
            <span className="ai-stack-cap">{section.dataIn}</span>
            {section.phases.map((p, i) => (
              <span key={p.label} className={cn("ai-layer", i + 1 === lit && "is-lit")} />
            ))}
            <span className="ai-stack-cap text-end">{section.dataOut}</span>
          </div>
        </div>
        <ol className="flex min-w-0 flex-col gap-4">
          {section.phases.map((p, i) => {
            const n = i + 1;
            return (
              <li
                key={p.label}
                aria-labelledby={`${phaseId(i)}-title`}
                className={cn("ai-phase", n === lit && "is-lit")}
                id={phaseId(i)}
              >
                <div className="flex min-w-0 flex-col gap-3">
                  <span className="flex items-center gap-3">
                    <span aria-hidden="true" className="ai-pnum">
                      {n}
                    </span>
                    <span className="ld-label text-muted">
                      {section.phaseLabel} {n} · {p.label}
                    </span>
                  </span>
                  <h3 className="ld-h3" id={`${phaseId(i)}-title`}>
                    {p.title}
                  </h3>
                  <p className="ld-small text-muted">{p.body}</p>
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                  <span className="ld-label text-muted">{section.specsLabel}</span>
                  <ul className="ai-specs">
                    {p.specs.map((s, j) => (
                      <li key={s}>
                        <code>
                          {n}.{j + 1}
                        </code>
                        <span>{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </Section>
  );
}
