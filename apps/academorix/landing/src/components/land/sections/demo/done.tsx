"use client";

/**
 * The done state (board LandDemoDone, the hero): the thanks on the reading-start side, and on the
 * other side the acknowledgement email as it lands (`@academorix/emails` `lead-acknowledged`, kind
 * demo), composed in the email frame. The reference appears only when the server returned one.
 */
import type { Ref } from "react";

import { intlTag, type Locale } from "@/src/functions/i18n/locale.function";
import type { DemoBookingCopy } from "@/src/constants/marketing/content/schema/land/demo.constant";
import { fill, fillNodes } from "@/src/constants/marketing/copy.constant";

import { Wordmark } from "#components/land/brand/wordmark";
import { Cap, More, Status } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { EmailFrame } from "#components/land/kit/frames";

const linkCls =
  "rounded-[2px] text-link underline underline-offset-3 hover:text-foreground active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export interface DoneInfo {
  name: string;
  email: string;
  academy: string;
  reference?: string;
  /** When the request was sent (ms since the epoch), for the email's "To … · date" line. */
  sentAt: number;
}

/** Dates as the site writes them: "Sat 14 Nov 2026, 10:42", Latin digits in Arabic. */
const DATE_LOCALE: Partial<Record<Locale, string>> = {
  en: "en-GB",
  ar: "ar-u-nu-latn",
  ru: "ru-RU",
};

/** The thanks: chip and reference, the title with the first name on the slab, the next steps. */
export function DemoDoneIntro({
  booking,
  info,
  address,
  headingId,
  ref,
}: {
  booking: DemoBookingCopy;
  info: DoneInfo;
  address: string;
  headingId: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const { done } = booking;
  const first = info.name.trim().split(/\s+/)[0] ?? "";
  return (
    <div
      ref={ref}
      aria-labelledby={headingId}
      className="flex min-w-0 scroll-mt-[calc(var(--ld-stack-h,72px)+24px)] flex-col items-start gap-6 focus:outline-none min-[1000px]:pt-6"
      role="status"
      tabIndex={-1}
    >
      <span className="flex flex-wrap items-center gap-3">
        <Status kind="ok">{done.chip}</Status>
        {info.reference ? (
          <span className="ld-small text-muted">
            {done.reference}{" "}
            <b className="font-mono text-foreground" dir="ltr">
              {info.reference}
            </b>
          </span>
        ) : null}
      </span>
      <h1 className="ld-h1" id={headingId}>
        {fillNodes(done.title, { name: <span className="ld-hl">{first}</span> })}
      </h1>
      <p className="ld-lead">
        {fillNodes(done.body, {
          email: (
            <bdi className="font-semibold" dir="ltr">
              {info.email.trim()}
            </bdi>
          ),
          academy: info.academy.trim(),
        })}
      </p>
      <div className="flex flex-col gap-4">
        <h2 className="ld-h4">{booking.nextTitle}</h2>
        <ol className="ld-next">
          {booking.next.map((s) => (
            <li key={s}>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      </div>
      <Actions>
        <Cta href={done.primary.href} size="lg" track="demo.done.explore" variant="secondary">
          {done.primary.label}
        </Cta>
        <More href={done.more.href} track="demo.done.setup">
          {done.more.label}
        </More>
      </Actions>
      <p className="ld-small text-muted">
        {fillNodes(info.reference ? done.help : done.helpNoReference, {
          address: (
            <a className={linkCls} href={`mailto:${address}`}>
              {address}
            </a>
          ),
        })}
      </p>
    </div>
  );
}

/** The acknowledgement email as the visitor receives it, in the page's language. */
export function DemoAckEmail({
  booking,
  info,
  locale,
}: {
  booking: DemoBookingCopy;
  info: DoneInfo;
  locale: Locale;
}) {
  const { ack } = booking.done;
  const email = info.email.trim();
  const date = new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? intlTag(locale), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(info.sentAt);
  return (
    <figure className="ld-shot">
      <div aria-label={fill(ack.alt, { email })} role="img">
        <EmailFrame from={ack.from} preheader={ack.intro} subject={ack.subject}>
          <div aria-hidden="true" className="flex flex-col gap-3 bg-surface-secondary p-3 sm:p-5">
            <span className="ld-fine text-muted">
              {fillNodes(ack.to, { email: <bdi dir="ltr">{email}</bdi>, date })}
            </span>
            <div className="flex flex-col gap-3.5 rounded-(--radius-lg) bg-surface p-5 shadow-(--surface-shadow) sm:p-7">
              <Wordmark className="h-5 w-auto self-start" locale={locale} />
              <span className="ld-eyebrow">{ack.eyebrow}</span>
              <span className="ld-h3">{ack.title}</span>
              <span className="ld-small">{ack.intro}</span>
              <ol className="ld-next dm-ack-next">
                {booking.next.map((s) => (
                  <li key={s}>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
              {info.reference ? (
                <span className="flex items-center gap-3 rounded-(--radius-lg) bg-surface-secondary px-3.5 py-2.5 text-[14px]">
                  <span className="text-muted">{ack.reference}</span>
                  <b className="font-mono" dir="ltr">
                    {info.reference}
                  </b>
                </span>
              ) : null}
              <span className="ld-small">{ack.reply}</span>
              <span className="ld-fine text-muted">{ack.reason}</span>
            </div>
          </div>
        </EmailFrame>
      </div>
      <Cap>{ack.caption}</Cap>
    </figure>
  );
}
