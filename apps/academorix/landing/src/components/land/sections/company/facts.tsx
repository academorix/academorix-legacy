/**
 * `companyFacts` — short facts about the company. `strip`: the About page's ruled strip ("Where
 * we are") under the section head; `columns`: the contact page's three columns, each with an icon
 * on its tile; `grid`: About's cards with the title in display type, a thumbnail each from the
 * brand illustration set (ACA-2945, boards LandAboutToday*). A flag is always beside the
 * country's name. `place` (the contact page, ACA-2339): the drawn plate of where we are beside the facts in rows,
 * the reply time with the working week drawn as seven days (working days by fill AND outline, the
 * week also in words). A flag is always beside the country's name. `flight` (the contact page,
 * ACA-2941): the night-flight map from the visitor's time zone to our office in Dubai (`flight.tsx`).
 */
import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { LEGAL_FORM, LEGAL_NAME } from "@academorix/domain/company-facts";
import { cn } from "@heroui/styles";
import { Fragment, type CSSProperties } from "react";

import { BrandIllustration } from "@/src/components/site/spot-illustration";
import { LOCALE_META } from "@/src/functions/i18n/locale.function";
import type { CompanyFactsSection } from "@/src/constants/marketing/content";

import { More, Section } from "../../kit/base";
import { Roll } from "../../kit/motion";
import type { SectionProps } from "../types";
import { AboutPlay } from "./about-play";
import { factRuns, legalNameSplit } from "./facts-text";
import { CompanyFlightSection } from "./flight";
import { CompanyIcon, CompanyPicto, Flags } from "./parts";
import { PlacePlate } from "./place-plate";

/** The registered name, isolated in a fact's text and never broken inside its legal form. */
const LEGAL = { name: LEGAL_NAME, form: LEGAL_FORM };

/** Drawings whose object is a symbol that never mirrors in right to left (the shield's tick). */
const UPRIGHT: ReadonlySet<BrandIllustrationName> = new Set(["security"]);

/**
 * A fact's text (ACA-2945): the registered name as one isolated Latin run that never breaks inside
 * its legal form (`LEGAL_FORM`), and in right-to-left text each Latin name its own isolated run
 * (`facts-text.ts`).
 */
function FactText({ text, rtl }: { text: string; rtl: boolean }) {
  const { head, form } = legalNameSplit(LEGAL);
  return factRuns(text, { rtl, legal: LEGAL }).map((run, i) =>
    run.kind === "legal" ? (
      <bdi key={i} lang="en">
        {head}
        <span className="whitespace-nowrap">{form}</span>
      </bdi>
    ) : run.kind === "latin" ? (
      <bdi key={i} className="co-ab-lat" lang="en">
        {run.text}
      </bdi>
    ) : (
      <Fragment key={i}>{run.text}</Fragment>
    ),
  );
}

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
    // About "Where Academorix stands today" (ACA-2336; ACA-2945, boards LandAboutToday*): six fact
    // cards, each with a thumbnail of the brand set (decorative: the title says the fact), one row
    // of six from 1,200 px. A number in a title rolls once into place; the cards rise once, in
    // reading order, when the row first comes into view (at rest with reduced motion).
    const rtl = LOCALE_META[site.locale].dir === "rtl";
    return (
      <Section headSize="h1" section={section} tone={section.tone}>
        <AboutPlay>
          <ul className="co-ab-facts">
            {section.items.map((f, i) => (
              <li
                key={f.title}
                className={cn("co-ab-fact", !f.illustration && "is-bare")}
                style={{ "--i": i } as CSSProperties}
              >
                {f.illustration ? (
                  <span className="co-ab-thumb">
                    <BrandIllustration
                      thumb
                      name={f.illustration}
                      upright={UPRIGHT.has(f.illustration)}
                    />
                  </span>
                ) : null}
                <H className="co-ab-fact-v">
                  <Flags className="co-ab-flags" codes={f.flags} />
                  {/\d/.test(f.title) ? <Roll value={f.title} /> : f.title}
                </H>
                <p className="co-ab-fact-b">
                  <FactText rtl={rtl} text={f.body} />
                </p>
                <span className="co-ab-fact-l">
                  {f.link ? <More href={f.link.href}>{f.link.label}</More> : null}
                </span>
              </li>
            ))}
          </ul>
        </AboutPlay>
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
