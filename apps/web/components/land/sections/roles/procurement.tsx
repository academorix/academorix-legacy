import { cn } from "@heroui/styles";

import type {
  ProcurementSection,
  RoleIntegrationsSection,
  RoleProcurementSection,
  SolutionIntegrationsSection,
} from "@/lib/marketing/content";

import { Checks, Head, More, Picto, Section, Status } from "../../kit/base";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

/**
 * `procurement` (and `roleProcurement`) — how buying works for this kind of customer: cards with an
 * icon, and beside them (when the section has one) a card of what to have ready, with small print
 * and a link under it; `roleProcurement` adds a card of the plans this kind of organisation
 * usually chooses (each line written from the price book in the document).
 */
export function Procurement({
  section,
}: SectionProps<ProcurementSection | RoleProcurementSection>) {
  const id = section.anchor ?? section._key;
  const list = section.checklist;
  const plans = "plans" in section ? section.plans : undefined;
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
    <ul className={cn("ld-fgrid", list || plans || section.items.length % 3 !== 0 ? "c2" : "")}>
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
          (list || plans) &&
            "grid items-start gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]",
        )}
      >
        <div className="flex min-w-0 flex-col">
          {head}
          {cards}
        </div>
        {list || plans ? (
          <aside className="flex flex-col gap-5">
            {list ? (
              <div className="ld-form gap-4!">
                <h3 className="ld-h3" id={`${id}-ready`}>
                  {list.heading}
                </h3>
                <Checks items={list.items} />
                {!plans && (list.note || list.link) ? (
                  <div className="flex flex-col items-start gap-4 border-t border-separator pt-5">
                    {list.note ? (
                      <p className="ld-small text-muted">{withFacts(list.note)}</p>
                    ) : null}
                    {list.link ? <More href={list.link.href}>{list.link.label}</More> : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            {plans ? (
              <div className="ld-form gap-1!">
                <h3 className="ld-h3 mb-2">{plans.heading}</h3>
                <ul className="flex flex-col">
                  {plans.items.map((p) => (
                    <li key={p.name} className="ro-plan">
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <b>{p.name}</b>
                        <span className="ld-small text-muted">{p.capacity}</span>
                      </span>
                      <span className="flex flex-col items-end gap-0.5 text-end">
                        <b className="ro-plan-v">{p.price}</b>
                        <span className="ld-small text-muted">{p.term}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                {plans.note ? <p className="ld-small mt-2 text-muted">{plans.note}</p> : null}
                {plans.link ? (
                  <More className="mt-3" href={plans.link.href}>
                    {plans.link.label}
                  </More>
                ) : null}
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>
    </section>
  );
}

/**
 * `solutionIntegrations` (and `roleIntegrations`) — what the work connects to: the pictogram
 * beside the name, its chip ("Live", or "Coming" for what is on the way) and a line.
 */
export function SolutionIntegrations({
  section,
  site,
}: SectionProps<SolutionIntegrationsSection | RoleIntegrationsSection>) {
  return (
    <Section section={section} tight>
      <ul className="ld-fgrid">
        {section.items.map((it) => (
          <li key={it.name} className="ld-feat ro-int">
            <Picto icon={it.icon} />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="flex items-start justify-between gap-2">
                <h3 className="ld-h3">{it.name}</h3>
                {it.status === "coming" ? (
                  <Status kind="coming">{site.settings.land.status.coming}</Status>
                ) : (
                  <Status kind="ok">{site.settings.labels.common.live}</Status>
                )}
              </span>
              <p className="ld-small text-muted">{withFacts(it.body)}</p>
            </span>
          </li>
        ))}
      </ul>
      {section.note ? <p className="ld-fine mt-4">{withFacts(section.note)}</p> : null}
    </Section>
  );
}
