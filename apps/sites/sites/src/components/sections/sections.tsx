import {
  formatMoney,
  siteText,
  upcomingSiteEvents,
  type SiteEventItem,
  type SiteEventKind,
  type SiteLink,
  type SiteLocale,
  type SiteSection,
} from "@academorix/domain";

import type { FrameLabels } from "@/src/functions/words.function";
import { httpsUrl, joinParts, localizeHref, paragraphs } from "@/src/functions/site-url.function";

/*
 * One renderer per allow-listed section kind (ADR-0021 §2). Content is plain text rendered as
 * React text nodes — never HTML — so nothing an editor types can become markup or script.
 */

interface Ctx {
  locale: SiteLocale;
  fallback: SiteLocale;
  labels: FrameLabels;
  /** The time of this request: an events section lists only what is still to come. */
  now: Date;
}

const external = (href: string) => /^https:\/\//i.test(href);

/** A country's name in the visited language (`AE` → "United Arab Emirates"); the code if unknown. */
function countryName(code: string, locale: SiteLocale): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** "17 Nov 2026, 17:00 – 18:30" from two venue-local wall-clock times. */
function eventWhen(e: SiteEventItem, locale: SiteLocale): string {
  // Wall-clock times, so they are formatted as UTC: no zone ever shifts what the academy wrote.
  const f = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  return f.formatRange(new Date(`${e.startsAt}:00Z`), new Date(`${e.endsAt}:00Z`));
}

const eventKindLabel = (kind: SiteEventKind, labels: FrameLabels): string =>
  kind === "camp" ? labels.eventCamp : kind === "trial" ? labels.eventTrial : labels.eventSession;

/** A profile link's visible text: its host and path, without the scheme. */
const profileText = (url: string): string =>
  url.replace(/^https:\/\/(www\.)?/i, "").replace(/\/$/, "");

export function SiteAnchor({
  link,
  ctx,
  className,
}: {
  link: SiteLink;
  ctx: Ctx;
  className?: string;
}) {
  const label = siteText(link.label, ctx.locale, ctx.fallback);
  const href = localizeHref(link.href, ctx.locale, ctx.fallback);
  return external(href) ? (
    <a className={className} href={href} rel="noopener noreferrer" target="_blank">
      {label}
    </a>
  ) : (
    <a className={className} href={href}>
      {label}
    </a>
  );
}

function Heading({ text, level = 2 }: { text: string; level?: 1 | 2 }) {
  if (!text) return null;
  return level === 1 ? <h1>{text}</h1> : <h2>{text}</h2>;
}

export function Section({
  section,
  ctx,
  first,
}: {
  section: SiteSection;
  ctx: Ctx;
  first: boolean;
}) {
  const t = (v: Parameters<typeof siteText>[0]) => siteText(v, ctx.locale, ctx.fallback);
  switch (section.kind) {
    case "hero":
      return (
        <section className="section hero">
          <Heading level={first ? 1 : 2} text={t(section.title)} />
          {t(section.subtitle) ? <p className="lead">{t(section.subtitle)}</p> : null}
          {section.cta ? <SiteAnchor className="button" ctx={ctx} link={section.cta} /> : null}
        </section>
      );
    case "text":
      return (
        <section className="section">
          <Heading level={first ? 1 : 2} text={t(section.title)} />
          {paragraphs(t(section.body)).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </section>
      );
    case "features":
      return (
        <section className="section">
          <Heading level={first ? 1 : 2} text={t(section.title)} />
          <ul className="features">
            {section.items.map((it, i) => (
              <li className="card" key={i}>
                <h3>{t(it.title)}</h3>
                {t(it.body) ? <p>{t(it.body)}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      );
    case "cta":
      return (
        <section className="section cta">
          <Heading level={first ? 1 : 2} text={t(section.title)} />
          <SiteAnchor className="button" ctx={ctx} link={section.link} />
        </section>
      );
    case "contact": {
      const address = [
        t(section.address),
        t(section.city),
        t(section.region),
        section.postalCode ?? "",
        section.country ? countryName(section.country, ctx.locale) : "",
      ].filter(Boolean);
      const social = (section.social ?? []).flatMap((u) => httpsUrl(u) ?? []);
      return (
        <section className="section">
          <Heading level={first ? 1 : 2} text={t(section.title)} />
          <dl className="contact">
            {section.email ? (
              <>
                <dt>{ctx.labels.email}</dt>
                <dd>
                  <a href={`mailto:${section.email}`}>{section.email}</a>
                </dd>
              </>
            ) : null}
            {section.phone ? (
              <>
                <dt>{ctx.labels.phone}</dt>
                <dd>
                  <a dir="ltr" href={`tel:${section.phone.replace(/[^0-9+]/g, "")}`}>
                    {section.phone}
                  </a>
                </dd>
              </>
            ) : null}
            {address.length ? (
              <>
                <dt>{ctx.labels.address}</dt>
                <dd>{joinParts(address, ctx.locale)}</dd>
              </>
            ) : null}
            {social.length ? (
              <>
                <dt>{ctx.labels.social}</dt>
                <dd>
                  <ul className="plain">
                    {social.map((u) => (
                      <li key={u}>
                        <a dir="ltr" href={u} rel="noopener noreferrer me" target="_blank">
                          {profileText(u)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            ) : null}
          </dl>
        </section>
      );
    }
    case "events": {
      const events = upcomingSiteEvents(section.items, ctx.now);
      return (
        <section className="section">
          <Heading level={first ? 1 : 2} text={t(section.title)} />
          {events.length === 0 ? <p className="muted">{ctx.labels.eventsNone}</p> : null}
          <ul className="features events" hidden={events.length === 0}>
            {events.map((e, i) => {
              const where = [
                t(e.venue),
                t(e.address),
                t(e.city),
                e.country ? countryName(e.country, ctx.locale) : "",
              ].filter(Boolean);
              return (
                <li className="card event" key={i}>
                  <p className="event-kind">
                    {eventKindLabel(e.type, ctx.labels)}
                    {e.cancelled ? <strong> · {ctx.labels.eventCancelled}</strong> : null}
                  </p>
                  <h3>{t(e.title)}</h3>
                  {t(e.description) ? <p>{t(e.description)}</p> : null}
                  <dl className="contact">
                    <dt>{ctx.labels.eventWhen}</dt>
                    <dd>
                      <time dateTime={e.startsAt}>{eventWhen(e, ctx.locale)}</time>
                    </dd>
                    <dt>{ctx.labels.eventWhere}</dt>
                    <dd>{joinParts(where, ctx.locale)}</dd>
                    {e.price ? (
                      <>
                        <dt>{ctx.labels.eventPrice}</dt>
                        <dd>
                          {e.price.amountMinor === 0
                            ? ctx.labels.eventFree
                            : formatMoney(e.price, ctx.locale)}
                        </dd>
                      </>
                    ) : null}
                  </dl>
                  {e.bookingUrl && !e.cancelled ? (
                    <SiteAnchor
                      className="button"
                      ctx={ctx}
                      link={{ label: { [ctx.locale]: ctx.labels.eventBook }, href: e.bookingUrl }}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      );
    }
    default:
      // A kind added to the union before this renderer knows it: skip, never guess.
      return null;
  }
}
