/**
 * The contact page's sections in the 2026-11 design (board LandContact) and its ACA-2339 revamp:
 *
 * - `contactDesk` — the route that fits the visitor's choice in the hero's picker beside the
 *   "Write to us" form, then the always-on band: safeguarding (its notice large, on the warning
 *   surface) and data and privacy (legal@ with a copy button, the Trust centre, a DPA), painted with
 *   the page whatever is chosen, never collapsed, never animated;
 * - `contactRoutes` — one card per kind of question, its action, links and address at the foot
 *   (the board's grid; kept for a dataset page still in that shape);
 * - `helpChatBand` — "Ask Academorix AI": what the public help chat answers, a picture of it and
 *   the button that opens it (where the chat is off, the button goes to the help centre).
 */
import { TriangleExclamation } from "@gravity-ui/icons";

import type {
  ContactDeskRoute,
  ContactDeskSection,
  ContactHeroSection,
  ContactRoutesSection,
  HelpChatBandSection,
} from "@/src/constants/marketing/content";

import { Eyebrow, Head, More, Section, Status, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "../types";
import { AskButton } from "./ask-button";
import { ContactForm } from "./contact-form";
import { ContactRoutePanel } from "./contact-route-panel";
import { CopyButton } from "./copy-button";
import { CompanyPicto, MailLink } from "./parts";

export function ContactDesk({ section, doc, site }: SectionProps<ContactDeskSection>) {
  const id = section.anchor ?? section._key;
  const sections = "sections" in doc ? (doc.sections ?? []) : [];
  const hero = sections.find((s) => s._type === "contactHero") as ContactHeroSection | undefined;
  const audiences = hero?.picker.audiences ?? [];
  const pinned = section.routes.filter((r) => r.pinned);
  const words = {
    yourRoute: section.yourRoute,
    everyRoute: section.everyRoute,
    everyHint: section.everyHint,
    pinnedHint: section.pinnedHint,
    newTab: site.settings.labels.library.opensInNewTab,
    coming: site.settings.land.status.coming,
  };
  const always = section.always;
  const alwaysId = always.anchor ?? `${id}-always`;
  return (
    <>
      <Section
        bare
        flushTop
        head={false}
        id={id}
        label={section.label}
        tight
        wrapClassName="co-desk-grid"
      >
        <ContactRoutePanel audiences={audiences} routes={section.routes} words={words} />
        <div className="co-hx-card co-form-card">
          <ContactForm
            audiences={audiences}
            common={site.settings.forms.common}
            copy={section.form}
          />
        </div>
      </Section>
      {pinned.length ? (
        <Section head={false} id={alwaysId} labelledBy={`${alwaysId}-heading`} tone="muted">
          <Head
            eyebrow={always.eyebrow}
            id={`${alwaysId}-heading`}
            mark={always.titleMark}
            title={always.title}
          />
          <div className="co-always-grid">
            {pinned.map((r) => (
              <PinnedRoute
                key={r.id}
                copy={always.copy}
                copied={always.copied}
                newTab={words.newTab}
                route={r}
              />
            ))}
          </div>
        </Section>
      ) : null}
    </>
  );
}

/**
 * One always-on route: a route with a notice (safeguarding) on the warning surface with its notice
 * large; any other (data and privacy) as a calm card with its address and a copy button.
 */
function PinnedRoute({
  route,
  copy,
  copied,
  newTab,
}: {
  route: ContactDeskRoute;
  copy: string;
  copied: string;
  newTab: string;
}) {
  const links = route.links?.filter((l) => l.status !== "coming") ?? [];
  const warn = Boolean(route.notice);
  // No element id equals an audience (`#privacy` must not scroll the page): `pin-` ids only.
  return (
    <article
      aria-labelledby={`pin-${route.id}`}
      className={warn ? "co-sg-card" : "co-hx-card co-pv-card"}
    >
      <div className="flex items-center gap-3.5">
        <CompanyPicto icon={route.icon} />
        <h3 className="ld-h3" id={`pin-${route.id}`}>
          {route.title}
        </h3>
      </div>
      {route.notice ? (
        <p className="co-big-notice">
          <TriangleExclamation aria-hidden="true" />
          <span>{route.notice}</span>
        </p>
      ) : null}
      <p className={warn ? "m-0" : "ld-small m-0 text-muted"}>{route.body}</p>
      {route.email ? (
        <div className="co-addr">
          <MailLink email={route.email} newTabLabel={newTab} />
          <CopyButton
            copied={copied}
            copy={copy}
            label={`${copy} ${route.email}`}
            text={route.email}
          />
        </div>
      ) : null}
      {links.length ? (
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {links.map((l) => (
            <More key={l.href + l.label} href={l.href}>
              {l.label}
            </More>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export function ContactRoutes({ section, site }: SectionProps<ContactRoutesSection>) {
  const id = section.anchor ?? section._key;
  const H = section.title ? "h3" : "h2";
  return (
    <Section
      bare
      flushTop
      head={false}
      id={id}
      label={section.title ? undefined : section.label}
      labelledBy={section.title ? `${id}-heading` : undefined}
      tight
    >
      {section.title ? (
        <header className="ld-head">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </header>
      ) : null}
      <ul className="ld-fgrid">
        {section.items.map((r) => {
          const live = r.links?.filter((l) => l.status !== "coming") ?? [];
          const coming = r.links?.filter((l) => l.status === "coming") ?? [];
          return (
            <li key={r.title} className="ld-feat gap-3.5!">
              <CompanyPicto icon={r.icon} />
              <H className="ld-h3">{r.title}</H>
              <p className="ld-small">{r.body}</p>
              {r.notice ? (
                <div className="flex w-full items-start gap-2 rounded-(--radius-lg) bg-warning-soft px-3 py-2.5 text-sm leading-snug text-warning-soft-foreground">
                  <TriangleExclamation aria-hidden="true" className="mt-0.5 size-4 flex-none" />
                  <span>{r.notice}</span>
                </div>
              ) : null}
              <div className="mt-auto flex w-full flex-col items-start gap-2 border-t border-separator pt-4">
                {r.action ? (
                  <Cta className="mb-1" href={r.action.href} variant="secondary">
                    {r.action.label}
                  </Cta>
                ) : null}
                {live.map((l) => (
                  <More key={l.href + l.label} href={l.href}>
                    {l.label}
                  </More>
                ))}
                {r.email ? (
                  <MailLink
                    email={r.email}
                    newTabLabel={site.settings.labels.library.opensInNewTab}
                  />
                ) : null}
                {coming.map((l) => (
                  <span key={l.label} className="flex min-h-8 items-center gap-2">
                    <span className="text-[15px] font-semibold text-muted">{l.label}</span>
                    <Status kind="coming">{site.settings.land.status.coming}</Status>
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function HelpChatBand({ section, site }: SectionProps<HelpChatBandSection>) {
  const id = section.anchor ?? section._key;
  const coming = section.status === "coming";
  return (
    <Section
      bare
      head={false}
      id={id}
      labelledBy={`${id}-heading`}
      tight
      tone={section.tone === "night" ? "night" : "muted"}
      wrapClassName="grid items-center gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
    >
      <div className="flex min-w-0 flex-col items-start gap-4">
        {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
        <Title id={`${id}-heading`} mark={section.titleMark}>
          {section.title}
        </Title>
        {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        <Actions className="mt-2">
          {coming ? (
            <Status kind="coming">{site.settings.land.status.coming}</Status>
          ) : (
            <AskButton href={section.href}>{section.button}</AskButton>
          )}
          {section.status === "beta" ? (
            <Status kind="beta">{site.settings.land.status.beta}</Status>
          ) : null}
          {section.note ? <span className="ld-small text-muted">{section.note}</span> : null}
        </Actions>
      </div>
      {section.shot ? (
        <Shot
          shot={section.shot}
          sizes="(max-width: 899px) 92vw, 480px"
          words={site.settings.land.status}
        />
      ) : null}
    </Section>
  );
}
