/**
 * The About page's own sections in the 2026-11 design (boards LandAboutP1, P2):
 *
 * - `aboutStory` — the story beside its pull line on a dark tile (the speed bars, the four jobs
 *   the product does as pictograms, the line in display type and who says it);
 * - `aboutCompany` — who we are, where we operate and how to reach us, as three cards of
 *   label/value facts;
 * - `aboutTeam` — the people behind it, by role (a name only once the person agrees).
 *
 * Server components; every word is content.
 */
import type {
  IconKey,
  AboutCompanySection,
  AboutStorySection,
  AboutTeamSection,
} from "@/src/constants/marketing/content";

import { Bars, Eyebrow, More, Picto, Section, Title } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { CompanyPicto, Details, Flag, MailLink } from "./parts";

/**
 * The six seats of the About story drawn on the story's tile (ACA-2336), in chapter order:
 * families, coaches, owners, the front desk and finance, athletes, safeguarding leads.
 */
const STORY_ICONS: readonly IconKey[] = [
  "persons",
  "checklist",
  "branches",
  "card",
  "medal",
  "shield",
];

export function AboutStory({ section }: SectionProps<AboutStorySection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section
      bare
      head={false}
      id={id}
      labelledBy={`${id}-heading`}
      wrapClassName="ld-frow items-stretch!"
    >
      <div className="ld-ftext justify-center">
        {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
        <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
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
          <Bars className="abs end-6 top-8 max-[639px]:hidden sm:end-10 sm:top-12" size="lg" />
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
    </Section>
  );
}

export function AboutTeam({ section }: SectionProps<AboutTeamSection>) {
  return (
    <Section flushTop tight section={section}>
      <ul className="ld-fgrid c4">
        {section.items.map((m) => (
          <li key={m.role} className="ld-feat gap-4!">
            <CompanyPicto icon={m.icon} size="lg" />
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

export function AboutCompany({ section, site }: SectionProps<AboutCompanySection>) {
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
                <MailLink
                  className="min-h-0 text-[15px]"
                  email={c.email}
                  newTabLabel={site.settings.labels.library.opensInNewTab}
                />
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
