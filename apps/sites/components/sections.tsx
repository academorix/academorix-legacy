import { siteText, type SiteLink, type SiteLocale, type SiteSection } from "@academorix/domain";

import type { FrameLabels } from "@/lib/labels";
import { localizeHref, paragraphs } from "@/lib/site-url";

/*
 * One renderer per allow-listed section kind (ADR-0021 §2). Content is plain text rendered as
 * React text nodes — never HTML — so nothing an editor types can become markup or script.
 */

interface Ctx {
  locale: SiteLocale;
  fallback: SiteLocale;
  labels: FrameLabels;
}

const external = (href: string) => /^https:\/\//i.test(href);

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
    case "contact":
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
            {t(section.address) ? (
              <>
                <dt>{ctx.labels.address}</dt>
                <dd>{t(section.address)}</dd>
              </>
            ) : null}
          </dl>
        </section>
      );
    default:
      // A kind added to the union before this renderer knows it: skip, never guess.
      return null;
  }
}
