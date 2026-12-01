/**
 * `companyFacts` — short facts about the company. `strip`: the About page's ruled strip ("Where
 * we are") under the section head; `columns`: the contact page's three columns, each with an icon
 * on its tile; `grid`: About's cards with the title in display type. A flag is always beside the
 * country's name. `place` (the contact page, ACA-2339): the drawn plate of where we are beside the facts in rows,
 * the reply time with the working week drawn as seven days (working days by fill AND outline, the
 * week also in words). A flag is always beside the country's name. `flight` (the contact page,
 * ACA-2941): the night-flight map from the visitor's time zone to our office in Dubai (`flight.tsx`).
 */
import { cn } from "@heroui/styles";

import type { CompanyFactsSection } from "@/lib/marketing/content";

import { More, Section } from "../../kit/base";
import { Roll } from "../../kit/motion";
import type { SectionProps } from "../types";
import { CompanyFlightSection } from "./flight";
import { CompanyIcon, CompanyPicto, Flags } from "./parts";
import { PlacePlate } from "./place-plate";

function Week({ week }: { week: NonNullable<CompanyFactsSection["items"][number]["week"]> }) {
  return (
    <p className="co-week">
      <span className="sr-only">{week.label}</span>
      <span aria-hidden="true" className="co-week-days">
        {week.days.map((d) => (
          <span key={d.name} className={cn("co-day", d.on && "is-on")}>
            {d.name}
          </span>
        ))}
      </span>
    </p>
  );
}

export function CompanyFacts({ section, site }: SectionProps<CompanyFactsSection>) {
  if (section.layout === "flight" && section.flight) {
    return <CompanyFlightSection flight={section.flight} section={section} site={site} />;
  }
  const columns = section.layout === "columns";
  // Item titles sit under the section title when there is one, else directly under the h1.
  const H = section.title ? "h3" : "h2";
  if (section.layout === "grid") {
    // About "Where Academorix stands today" (ACA-2336): cards, the title in display type; a number
    // in it (the sport count, interpolated in the content) rolls once into place.
    return (
      <Section headSize="h1" section={section} tone={section.tone}>
        <ul className="co-ab-facts">
          {section.items.map((f) => (
            <li key={f.title} className="ld-feat">
              <H className="co-ab-fact-v">
                <Flags codes={f.flags} />
                {/\d/.test(f.title) ? <Roll value={f.title} /> : f.title}
              </H>
              <p className="ld-small">{f.body}</p>
              {f.link ? (
                <More className="mt-auto" href={f.link.href}>
                  {f.link.label}
                </More>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>
    );
  }
  if (section.layout === "place" && section.place) {
    const capId = `${section.anchor ?? section._key}-place`;
    return (
      <Section section={section} wrapClassName="co-place">
        <div className="co-place-grid">
          <PlacePlate id={capId} place={section.place} />
          <ul className="co-facts">
            {section.items.map((f) => (
              <li key={f.title} className="co-fact">
                <CompanyPicto icon={f.icon} />
                <div className="min-w-0">
                  <H className="text-base leading-snug font-semibold">{f.title}</H>
                  <p className="ld-small mt-1 text-muted">
                    <Flags className="me-2 align-[-2px]" codes={f.flags} />
                    {f.body}
                  </p>
                  {f.week ? <Week week={f.week} /> : null}
                  {f.link ? (
                    <More className="mt-1" href={f.link.href}>
                      {f.link.label}
                    </More>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Section>
    );
  }
  if (columns) {
    return (
      <Section section={section} tight>
        <ul className="grid gap-10 md:grid-cols-3 md:gap-(--ld-col-gap)">
          {section.items.map((f) => (
            <li key={f.title} className="flex min-w-0 flex-col items-start gap-3">
              <CompanyPicto icon={f.icon} size="sm" />
              <H className="ld-h3">{f.title}</H>
              <p className="ld-small text-muted">
                <Flags className="me-2 align-[-2px]" codes={f.flags} />
                {f.body}
              </p>
              {f.link ? <More href={f.link.href}>{f.link.label}</More> : null}
            </li>
          ))}
        </ul>
      </Section>
    );
  }
  return (
    <Section section={section} tight tone={section.tone}>
      <ul className="ld-stats">
        {section.items.map((f) => (
          <li key={f.title} className="ld-stat">
            {f.flags?.length ? (
              <Flags codes={f.flags} />
            ) : f.icon ? (
              <span aria-hidden="true" className="text-muted [&_svg]:size-5">
                <CompanyIcon name={f.icon} />
              </span>
            ) : null}
            <H className={cn("ld-h3 font-semibold")}>{f.title}</H>
            <p className="ld-small text-muted">{f.body}</p>
            {f.link ? (
              <More className="text-sm" href={f.link.href}>
                {f.link.label}
              </More>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}
