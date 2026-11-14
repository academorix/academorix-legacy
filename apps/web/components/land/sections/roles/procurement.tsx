import { cn } from "@heroui/styles";

import type { ProcurementSection, SolutionIntegrationsSection } from "@/lib/marketing/content";

import { Checks, Head, More, Picto, Section, Status } from "../../kit/base";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

/**
 * `procurement` — how buying works for this kind of customer: cards with an icon, and beside them
 * (when the section has one) a card of what to have ready, with small print and a link under it.
 */
export function Procurement({ section }: SectionProps<ProcurementSection>) {
  const id = section.anchor ?? section._key;
  const list = section.checklist;
  const head = (
    <Head
      eyebrow={section.eyebrow}
      id={section.title ? `${id}-heading` : undefined}
      lede={section.lede}
      mark={section.titleMark}
      title={section.title}
    />
  );
  const cards = (
    <ul className={cn("ld-fgrid", list || section.items.length % 3 !== 0 ? "c2" : "")}>
      {section.items.map((p) => (
        <li key={p.title} className="ld-feat">
          <Picto icon={p.icon} />
          <h3 className="ld-h3">{p.title}</h3>
          <p className="ld-small text-muted">{withFacts(p.body)}</p>
        </li>
      ))}
    </ul>
  );
  return (
    <section
      aria-labelledby={section.title ? `${id}-heading` : undefined}
      className={cn(
        "ld-sec tight",
        section.tone === "night" ? "dark ld-band" : section.tone === "muted" && "alt",
      )}
      id={id}
    >
      <div
        className={cn(
          "ld-wrap",
          list &&
            "grid items-start gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]",
        )}
      >
        <div className="flex min-w-0 flex-col">
          {head}
          {cards}
        </div>
        {list ? (
          <aside aria-labelledby={`${id}-ready`} className="ld-form gap-5!">
            <h3 className="ld-h3" id={`${id}-ready`}>
              {list.heading}
            </h3>
            <Checks items={list.items} />
            {list.note || list.link ? (
              <div className="flex flex-col items-start gap-4 border-t border-separator pt-5">
                {list.note ? <p className="ld-small text-muted">{withFacts(list.note)}</p> : null}
                {list.link ? <More href={list.link.href}>{list.link.label}</More> : null}
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>
    </section>
  );
}

/** `solutionIntegrations` — the integrations that work today, each with its live chip. */
export function SolutionIntegrations({ section, site }: SectionProps<SolutionIntegrationsSection>) {
  return (
    <Section section={section} tight>
      <ul className="ld-fgrid">
        {section.items.map((it) => (
          <li key={it.name} className="ld-feat">
            <span className="flex w-full items-start justify-between gap-3">
              <Picto icon={it.icon} />
              <Status kind="ok">{site.settings.labels.common.live}</Status>
            </span>
            <h3 className="ld-h3">{it.name}</h3>
            <p className="ld-small text-muted">{withFacts(it.body)}</p>
          </li>
        ))}
      </ul>
      {section.note ? <p className="ld-fine mt-4">{withFacts(section.note)}</p> : null}
    </Section>
  );
}
