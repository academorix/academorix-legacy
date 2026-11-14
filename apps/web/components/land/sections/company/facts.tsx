/**
 * `companyFacts` — short facts about the company. `strip`: the About page's ruled strip ("Where
 * we are") under the section head; `columns`: the contact page's three columns, each with an icon
 * on its tile. A flag is always beside the country's name.
 */
import { cn } from "@heroui/styles";

import type { CompanyFactsSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { More, Picto, Section } from "../../kit/base";
import type { SectionProps } from "../types";
import { Flags } from "./parts";

export function CompanyFacts({ section }: SectionProps<CompanyFactsSection>) {
  const columns = section.layout === "columns";
  // Item titles sit under the section title when there is one, else directly under the h1.
  const H = section.title ? "h3" : "h2";
  if (columns) {
    return (
      <Section section={section} tight>
        <ul className="grid gap-10 md:grid-cols-3 md:gap-(--ld-col-gap)">
          {section.items.map((f) => (
            <li key={f.title} className="flex min-w-0 flex-col items-start gap-3">
              {f.icon ? <Picto icon={f.icon} size="sm" /> : null}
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
                <Icon name={f.icon} />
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
