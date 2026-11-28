/**
 * `demoBooking` in the 2026-11 design (canvas v43 boards LandDemo and LandDemoDone): the hero band
 * (no slanted panel); on the reading-start side the title, what to expect, what happens next and
 * the trial link; on the other side the request form, which becomes the failed states or the done
 * state (thanks and the acknowledgement email) in place (`./booking-client.tsx`).
 *
 * Plan names come from the pricing document, sport names from the sport documents; labels and
 * messages from `siteSettings.forms`; the words around the form from the section's `booking`.
 * Step 2 of the boards ("Pick a time", LandDemoTimeP1..P3, with the change and cancel pages) is not
 * built for launch (CTO decision on ACA-2345: no third-party scheduler, no new processor or key):
 * the request is our own form and the team replies with a calendar invite. Under the trial link
 * the intro names the contact address for visitors who would rather write (`booking.contact`).
 */
import type { DemoBookingSection } from "@/lib/marketing/content";
import { fillNodes } from "@/lib/marketing/copy";
import { storageFlag } from "@/lib/marketing/regions/storage";

import { Checks, Eyebrow, More, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { DemoBookingClient } from "./booking-client";

/** Marks the wrapper with `?plan=` (letters, digits, dash and underscore only). */
const PLAN_SCRIPT =
  '(function(s){try{var p=new URLSearchParams(location.search).get("plan");if(p&&/^[a-z0-9_-]{1,40}$/i.test(p))s.parentElement.setAttribute("data-plan",p)}catch(e){}})(document.currentScript)';

const linkCls =
  "rounded-[2px] text-link underline underline-offset-3 hover:text-foreground active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** A plan id as it may appear inside a CSS attribute selector. */
const cssId = (id: string) => id.replace(/[^a-z0-9_-]/gi, "");

export function DemoBooking({ section, site }: SectionProps<DemoBookingSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  const booking = section.booking;
  const sports = [
    ...Object.entries(site.sportNames).map(([key, label]) => ({ id: key, label })),
    { id: "other", label: site.settings.forms.demo.otherSport },
  ];
  // `?plan=` is honoured only for a plan the pricing document names (ids the endpoint accepts).
  const plans = site.plans.map((p) => ({ id: p.id, label: p.name }));
  const address = site.settings.contact.email;

  const intro = (
    <div className="flex min-w-0 flex-col items-start gap-6 min-[1000px]:pt-6">
      {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
      <Title as="h1" id={headingId} mark={section.titleMark} size="h1">
        {section.title}
      </Title>
      <p className="ld-lead">{section.body}</p>
      <div className="flex flex-col gap-3">
        <h2 className="ld-h4">{section.expectTitle}</h2>
        <Checks items={section.expect} />
      </div>
      {booking ? (
        <>
          <div className="flex flex-col gap-4 pt-2">
            <h2 className="ld-h4">{booking.nextTitle}</h2>
            <ol className="ld-next">
              {booking.next.map((s) => (
                <li key={s}>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </div>
          <p className="ld-small flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
            {booking.trialPrompt}
            <More href={booking.trial.href} track="demo.trial">
              {booking.trial.label}
            </More>
          </p>
          {booking.contact ? (
            <p className="ld-small text-muted">
              {fillNodes(booking.contact, {
                address: (
                  <a className={linkCls} dir="ltr" href={`mailto:${address}`}>
                    {address}
                  </a>
                ),
              })}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );

  return (
    <section
      aria-labelledby={headingId}
      className="ld-hero pt-(--ld-sec-tight)! pb-(--ld-sec)!"
      id={id}
    >
      <div className="ld-wrap" data-plan-root="" suppressHydrationWarning>
        {booking ? (
          <>
            {/* `?plan=` is read before the first paint, so the form's plan notice never pushes
                the fields down after load (no layout shift): the script marks this wrapper, and
                the rule below shows the notice of a plan the pricing document names. */}
            <script dangerouslySetInnerHTML={{ __html: PLAN_SCRIPT }} />
            <style>
              {plans
                .map(
                  (p) =>
                    `[data-plan="${cssId(p.id)}"] [data-plan-notice="${cssId(p.id)}"]{display:flex}`,
                )
                .join("")}
            </style>
            <DemoBookingClient
              address={address}
              booking={booking}
              copy={site.settings.forms}
              headingId={headingId}
              hostingCode={storageFlag()}
              intro={intro}
              locale={site.locale}
              plans={plans}
              sports={sports}
            />
          </>
        ) : (
          intro
        )}
      </div>
    </section>
  );
}
