/**
 * The careers parts (About's #careers card and the /careers page, boards LandCareers and
 * LandCareersEmpty).
 *
 * `careersBand` — the careers card (About's #careers and the /careers page): an icon on its
 * tile, the eyebrow with whether roles are open, the title, one sentence, and the way to
 * introduce yourself. The link to the open roles shows only while careers are visible
 * (`siteSettings.careersVisible`; the /careers route redirects to /about otherwise).
 */
import { money } from "@academorix/domain";
import { Clock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  CareersBandSection,
  CareersHiringSection,
  CareersRolesSection,
  SalaryRange,
} from "@/src/constants/marketing/content";

import { Eyebrow, Head, More, Picto, Section, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { formatPrice } from "../pricing/format";
import type { SectionProps } from "../types";
import { RolesList } from "./roles-list";

export function CareersBand({ section, site }: SectionProps<CareersBandSection>) {
  const id = section.anchor ?? section._key;
  const link = site.settings.careersVisible ? section.link : undefined;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec tight flush-top" id={id}>
      <div className="ld-wrap">
        <div className="ld-form gap-6! md:flex-row! md:items-center md:gap-10! md:p-10!">
          <Picto icon={section.icon} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            <span className="flex flex-wrap items-center gap-3">
              {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              {section.status ? (
                <span className="ld-st">
                  <Clock aria-hidden="true" />
                  {section.status}
                </span>
              ) : null}
            </span>
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title}
            </Title>
            <p className="ld-body max-w-[640px] text-muted">{section.body}</p>
            {link || section.secondary ? (
              <span className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
                {link ? <More href={link.href}>{link.label}</More> : null}
                {section.secondary ? (
                  <More href={section.secondary.href}>{section.secondary.label}</More>
                ) : null}
              </span>
            ) : null}
          </div>
          <div className="flex flex-none flex-col items-start gap-3">
            <Cta href={section.cta.href} size="lg" variant="secondary">
              {section.cta.label}
            </Cta>
            {section.note ? <p className="ld-fine">{section.note}</p> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * `careersRoles` — the open roles (board LandCareers) or, with none open, the empty card (board
 * LandCareersEmpty): a briefcase on its tile, "No roles open right now", one sentence, and the
 * two ways on (contact us, about us). Salaries are formatted from minor units.
 */
export function CareersRoles({ section }: SectionProps<CareersRolesSection>) {
  const id = section.anchor ?? section._key;
  const roles = section.roles ?? [];
  if (!roles.length) {
    const e = section.empty;
    return (
      <section aria-labelledby={`${id}-heading`} className="ld-sec tight flush-top" id={id}>
        <div className="ld-wrap">
          <div className="ld-form items-center! gap-4! py-12! text-center md:px-16!">
            <Picto icon={e.icon} />
            <Title id={`${id}-heading`}>{e.title}</Title>
            <p className="ld-body max-w-[560px] text-muted">{e.body}</p>
            <Actions className="justify-center">
              <Cta href={e.primary.href} variant="secondary">
                {e.primary.label}
              </Cta>
              {e.secondary ? (
                <Cta href={e.secondary.href} variant="ghost">
                  {e.secondary.label}
                </Cta>
              ) : null}
            </Actions>
            {e.note ? <p className="ld-fine">{e.note}</p> : null}
          </div>
        </div>
      </section>
    );
  }
  const salary = (s: SalaryRange) =>
    section.salaryPattern
      .replace("{min}", formatPrice(money(s.min, s.currency)))
      .replace("{max}", formatPrice(money(s.max, s.currency)));
  const title = section.title?.replace("{count}", String(roles.length));
  return (
    <Section section={{ ...section, title }} tight flushTop>
      <RolesList
        allTeams={section.allTeams}
        filterLabel={section.filterLabel}
        roles={roles.map((r) => ({
          title: r.title,
          team: r.team,
          body: r.body,
          location: r.location,
          hours: r.hours,
          salary: r.salary ? salary(r.salary) : undefined,
          href: r.href,
        }))}
      />
      {section.note ? <p className="ld-fine mt-4">{section.note}</p> : null}
    </Section>
  );
}

/** `careersHiring` — "How we hire": the head on one side, the numbered steps on the other. */
export function CareersHiring({ section }: SectionProps<CareersHiringSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={section.title ? `${id}-heading` : undefined}
      className={cn(
        "ld-sec",
        section.tone === "night" ? "dark ld-band" : section.tone === "default" ? "" : "alt",
      )}
      id={id}
    >
      <div className="ld-wrap grid items-center gap-10 min-[900px]:grid-cols-2 min-[900px]:gap-(--ld-col-gap)">
        <Head
          className="mb-0!"
          eyebrow={section.eyebrow}
          id={`${id}-heading`}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
        <ol className="m-0 flex list-none flex-col gap-4 p-0">
          {section.items.map((s, i) => (
            <li key={s.title} className="flex items-start gap-4">
              <span
                aria-hidden="true"
                className="grid size-7 flex-none place-items-center rounded-[4px] bg-accent-soft text-sm font-bold text-accent-soft-foreground tabular-nums"
              >
                {i + 1}
              </span>
              <p className="ld-small m-0 pt-0.5">
                <strong className="font-semibold text-foreground">{s.title}</strong>
                {s.body ? <span className="text-muted"> {s.body}</span> : null}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
