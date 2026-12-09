/**
 * The Contact page's "Where we are", direction B "Night flight" (ACA-2941; boards ContactMap B
 * Dark, Light, Phone and BStill on academorix-site-canvas, owner approved 1 Dec 2026): the title
 * and the place line, a seat-back screen with the moving map from the visitor's time zone to our
 * office in Dubai and its instruments (`flight-client.tsx`), the line that says the route stays on
 * the device with a quiet way to the form, and the facts under it.
 *
 * - The screen stays Night in both page themes (a `.dark` stage, like the Trust slab); the page
 *   around it follows the theme.
 * - Places are facts only: the map marks our office (Dubai) and where academy data is stored
 *   (Helsinki, Finland, for now: legal v1.0.5); no country is drawn as where academies are. The UAE and Saudi Arabia appear only as
 *   local options, the line under "Where we work" (CTO, 1 Dec 2026).
 * - Every word comes from the section (`CompanyFlight`), translated like the rest of the page;
 *   the legal company name never breaks across lines (`bdi`, nowrap).
 * - One lime action in view: the form above keeps Send message; "Write to us" here is a ghost
 *   button and does not claim the page's lime action.
 *
 * Server component; the screen is a client island.
 */
import { Lock } from "@gravity-ui/icons";
import type { ReactNode } from "react";

import type { CompanyFactsSection, CompanyFlight } from "@/src/constants/marketing/content";
import { LEGAL_ENTITY } from "@/src/functions/marketing/site.function";

import { Head, More, Section } from "../../kit/base";
import { Cta } from "../../kit/cta";
import type { SiteContext } from "../types";
import { FlightScreen } from "./flight-client";
import { CompanyPicto, Flags } from "./parts";

/** Text with the legal company name kept on one line, isolated (it stays Latin in every language). */
export function withCompany(text: string): ReactNode {
  const name = LEGAL_ENTITY.legalName;
  const at = text.indexOf(name);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <bdi className="whitespace-nowrap">{name}</bdi>
      {text.slice(at + name.length)}
    </>
  );
}

export function CompanyFlightSection({
  section,
  flight,
  site,
}: {
  section: CompanyFactsSection;
  flight: CompanyFlight;
  site: SiteContext;
}) {
  const anchor = section.anchor ?? section._key;
  const headingId = `${anchor}-heading`;
  const H = section.title ? "h3" : "h2";
  return (
    <Section bare head={false} id={anchor} labelledBy={headingId} wrapClassName="cm-sec">
      <div className="cm-top">
        <Head
          eyebrow={section.eyebrow}
          id={headingId}
          mark={section.titleMark}
          title={section.title}
        />
        {section.place ? (
          <p className="cm-place">
            <b>{section.place.title}</b>
            {section.place.body ? <span>{withCompany(section.place.body)}</span> : null}
          </p>
        ) : null}
      </div>
      <div aria-label={flight.screenLabel} className="dark cm-screen" role="group">
        <FlightScreen locale={site.locale} words={flight} />
      </div>
      <div className="cm-foot">
        <p className="cm-priv">
          <Lock aria-hidden="true" />
          <span>{flight.privacy}</span>
        </p>
        <Cta href={flight.write.href} variant="ghost" volt={false}>
          {flight.write.label}
        </Cta>
      </div>
      <ul className="cm-facts">
        {section.items.map((f) => (
          <li key={f.title} className="cm-fact">
            <CompanyPicto icon={f.icon} />
            <div className="min-w-0">
              <H className="cm-fact-t">{f.title}</H>
              <p className="cm-fact-b">
                <Flags className="me-2 align-[-2px]" codes={f.flags} />
                {withCompany(f.body)}
              </p>
              {f.note ? <p className="cm-fact-b cm-local">{f.note}</p> : null}
              {f.link ? <More href={f.link.href}>{f.link.label}</More> : null}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
