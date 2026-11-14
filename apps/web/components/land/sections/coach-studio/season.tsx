import { cn } from "@heroui/styles";

import type { StudioSeasonSection } from "@/lib/marketing/content";

import { Section, Status, Title } from "../../kit/base";
import type { SectionProps } from "../types";

/**
 * `studioSeason` — the season plan (LandCoachStudioP4), shown with its status chip while it is not
 * shipped: the words on the reading-start side, the term's weeks on the far side, each with its
 * theme and a bar that is lime while the week is part of the phase named under them.
 */
export function StudioSeason({ section, site }: SectionProps<StudioSeasonSection>) {
  const id = section.anchor ?? section._key;
  const status = section.status && section.status !== "shipped" ? section.status : null;
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className="cs-season-row">
        <div className="flex flex-col items-start gap-4">
          {status ? <Status kind={status}>{site.settings.land.status[status]}</Status> : null}
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
          <p className="ld-body m-0 text-muted">{section.body}</p>
        </div>
        <figure aria-label={section.label} className="m-0 flex min-w-0 flex-col gap-2" role="img">
          <div aria-hidden="true" className="flex items-center justify-between gap-3">
            <b className="text-sm font-semibold">{section.team}</b>
            <span className="text-[12px] text-muted">{section.range}</span>
          </div>
          <ol aria-hidden="true" className="cs-season">
            {section.weeks.map((w) => (
              <li key={w.week}>
                <span className="cs-wk">
                  <span>{w.week}</span>
                  <b>{w.title}</b>
                </span>
                <i className={cn("cs-phase", w.phase && "on")} />
              </li>
            ))}
          </ol>
          {section.phaseNote ? (
            <p aria-hidden="true" className="m-0 text-[12px] text-muted">
              {section.phaseNote}
            </p>
          ) : null}
        </figure>
      </div>
    </Section>
  );
}
