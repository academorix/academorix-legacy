/**
 * The contact page's sections in the 2026-11 design (board LandContact):
 *
 * - `contactRoutes` — one card per kind of question, its action, links and address at the foot;
 * - `helpChatBand` — "Ask Academorix AI": what the public help chat answers, a picture of it and
 *   the button that opens it (where the chat is off, the button goes to the help centre).
 */
import { TriangleExclamation } from "@gravity-ui/icons";

import type { ContactRoutesSection, HelpChatBandSection } from "@/lib/marketing/content";

import { Eyebrow, More, Status, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { AskButton } from "./ask-button";
import { CompanyPicto, MailLink } from "./parts";

export function ContactRoutes({ section, site }: SectionProps<ContactRoutesSection>) {
  const id = section.anchor ?? section._key;
  const H = section.title ? "h3" : "h2";
  return (
    <section
      aria-label={section.title ? undefined : section.label}
      aria-labelledby={section.title ? `${id}-heading` : undefined}
      className="ld-sec tight flush-top"
      id={id}
    >
      <div className="ld-wrap">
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
                  <div className="flex w-full items-start gap-2 rounded-(--radius) bg-warning-soft px-3 py-2.5 text-sm leading-snug text-warning-soft-foreground">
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
      </div>
    </section>
  );
}

export function HelpChatBand({ section, site }: SectionProps<HelpChatBandSection>) {
  const id = section.anchor ?? section._key;
  const coming = section.status === "coming";
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={section.tone === "night" ? "ld-sec tight dark ld-band" : "ld-sec tight alt"}
      id={id}
    >
      <div className="ld-wrap grid items-center gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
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
      </div>
    </section>
  );
}
