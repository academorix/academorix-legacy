/**
 * The About page's own sections in the 2026-11 design (boards LandAboutP1, P2):
 *
 * - `aboutStory` — the story beside its pull line on a dark tile (the speed bars, the four jobs
 *   the product does as pictograms, the line in display type and who says it);
 * - `aboutBeliefs` — three commitments as cards;
 * - `aboutCompany` — who we are, where we operate and how to reach us, as three cards of
 *   label/value facts;
 * - `aboutTeam` — the people behind it, by role (a name only once the person agrees).
 *
 * Server components; every word is content.
 */
import type { IconKey } from "@/lib/marketing/content";
import type {
  AboutBeliefsSection,
  AboutCompanySection,
  AboutStorySection,
  AboutTeamSection,
} from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { Bars, Eyebrow, More, Picto, Section, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { Details, Flag } from "./parts";

/** The four jobs drawn on the story's tile: the squad, the schedule, safety, payments. */
const STORY_ICONS: readonly IconKey[] = ["persons", "calendar", "shield", "card"];

export function AboutStory({ section }: SectionProps<AboutStorySection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec" id={id}>
      <div className="ld-wrap ld-frow items-stretch!">
        <div className="ld-ftext justify-center">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
          {section.paragraphs.map((p) => (
            <p key={p} className="ld-body">
              {p}
            </p>
          ))}
        </div>
        {section.quote ? (
          <figure className="ld-co-pull dark">
            <Bars className="abs end-6 top-8 sm:end-10 sm:top-12" size="lg" />
            <span aria-hidden="true" className="flex flex-wrap gap-3">
              {STORY_ICONS.map((i) => (
                <Picto key={i} icon={i} size="lg" />
              ))}
            </span>
            <blockquote className="m-0">
              <q>{section.quote}</q>
            </blockquote>
            {section.caption ? (
              <figcaption className="ld-small text-muted">{section.caption}</figcaption>
            ) : null}
          </figure>
        ) : null}
      </div>
    </section>
  );
}

export function AboutBeliefs({ section }: SectionProps<AboutBeliefsSection>) {
  return (
    <Section section={section}>
      <ul className="ld-fgrid">
        {section.items.map((b) => (
          <li key={b.title} className="ld-feat">
            <Picto pictogram={b.pictogram} />
            <h3 className="ld-h3">{b.title}</h3>
            <p className="ld-small">{b.body}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function AboutTeam({ section }: SectionProps<AboutTeamSection>) {
  return (
    <Section flushTop tight section={section}>
      <ul className="ld-fgrid c4">
        {section.items.map((m) => (
          <li key={m.role} className="ld-feat gap-4!">
            <span
              aria-hidden="true"
              className="grid size-[72px] flex-none place-items-center rounded-(--radius-lg) bg-default text-muted [&_svg]:size-8"
            >
              {m.icon ? <Icon name={m.icon} /> : null}
            </span>
            <span className="flex flex-col gap-1">
              <h3 className="ld-h3">{m.role}</h3>
              {m.name ? <span className="ld-small text-muted">{m.name}</span> : null}
            </span>
            <p className="ld-small">{m.body}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function AboutCompany({ section }: SectionProps<AboutCompanySection>) {
  const { company, regions, contact } = section;
  return (
    <Section section={section} tight tone={section.tone ?? "muted"}>
      <ul className="ld-fgrid">
        <li className="ld-feat gap-4!">
          <h3 className="ld-h3">{company.heading}</h3>
          {company.paragraphs.map((p) => (
            <p key={p} className="ld-small">
              {p}
            </p>
          ))}
          <Details rows={company.details} />
        </li>
        <li className="ld-feat gap-4!">
          <h3 className="ld-h3">{regions.heading}</h3>
          <p className="ld-small">{regions.body}</p>
          {regions.details?.length ? (
            <Details
              rows={regions.details.map((d) => ({
                label: d.label,
                value: d.flag ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Flag code={d.flag} />
                    {d.value}
                  </span>
                ) : (
                  d.value
                ),
              }))}
            />
          ) : (
            <ul className="flex flex-wrap gap-2">
              {[...regions.places, ...regions.languages].map((p) => (
                <li key={p} className="ld-chip">
                  {p}
                </li>
              ))}
            </ul>
          )}
        </li>
        <li className="ld-feat gap-4!">
          <h3 className="ld-h3">{contact.heading}</h3>
          <p className="ld-small">{contact.body}</p>
          <Details
            rows={contact.items.map((c) => ({
              label: c.label,
              value: (
                <a
                  className="rounded-(--radius) text-link underline underline-offset-3 transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  dir="ltr"
                  href={`mailto:${c.email}`}
                >
                  {c.email}
                </a>
              ),
            }))}
          />
          {contact.link ? (
            <More className="mt-auto" href={contact.link.href}>
              {contact.link.label}
            </More>
          ) : null}
        </li>
      </ul>
    </Section>
  );
}
