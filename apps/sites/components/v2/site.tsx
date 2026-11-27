import {
  formatMoney,
  REGISTRY_SPORTS,
  shareSportName,
  type PublicSiteDocument,
  type PublicSitePage,
  type PublicSiteSection,
  type SiteLink,
  type SiteLiveData,
  type SiteLiveItem,
  type SiteLocale,
  type SiteText,
  type SportKey,
} from "@academorix/domain";
import type { ReactNode } from "react";

import type { FrameLabels } from "@/lib/labels";
import { LANGUAGE_NAMES } from "@/lib/labels";
import { httpsUrl, joinParts, localizeHref, paragraphs } from "@/lib/site-url";
import type { V2Labels } from "@/lib/v2-labels";
import {
  agesLine,
  anchorHref,
  anchorId,
  dateBlock,
  daysLine,
  directionsUrl,
  initial,
  liveItems,
  OUTBOUND_REL,
  scheduleTable,
  sportNames,
  tx,
  weekdayName,
  whenLine,
} from "@/lib/v2-view";

/*
 * The redesigned academy site (plan sites-builder-2026-11-12, Stage 1; canvas SiteHome /
 * SiteMobile). Server components only, no client JavaScript: the phone menu, the schedule groups
 * and the questions are <details>. Every word is the academy's own (the published document, or
 * the labels it typed for the records it chose) or the frame's few labels; content is rendered as
 * React text, never HTML.
 */

export interface V2Ctx {
  doc: PublicSiteDocument;
  page: PublicSitePage;
  locale: SiteLocale;
  fallback: SiteLocale;
  labels: FrameLabels;
  v2: V2Labels;
  live: SiteLiveData | null;
  now: Date;
  academy: { name: string; logo: string | null };
  /** The not-found view: no link is the current page (its language links lead home). */
  missing?: boolean;
}

const t = (ctx: V2Ctx, v: SiteText | null | undefined) => tx(v, ctx.locale, ctx.fallback);
const external = (href: string) => /^https:\/\//i.test(href);

export function V2Link({
  link,
  ctx,
  className,
  current,
}: {
  link: SiteLink | null | undefined;
  ctx: V2Ctx;
  className?: string;
  /** "page": this link is the page shown; "true": the page shown sits under it (where you are). */
  current?: "page" | "true";
}) {
  if (!link) return null;
  const label = t(ctx, link.label);
  if (!label) return null;
  const href = anchorHref(localizeHref(link.href, ctx.locale, ctx.fallback));
  return external(href) ? (
    <a className={className} href={href} rel={OUTBOUND_REL} target="_blank">
      {label}
      <span className="v2-visually-hidden"> {ctx.v2.newTab}</span>
    </a>
  ) : (
    <a aria-current={current} className={className} href={href}>
      {label}
    </a>
  );
}

// --- frame -------------------------------------------------------------------------------------

function Mark({ ctx }: { ctx: V2Ctx }) {
  return (
    <span aria-hidden="true" className="v2-mark">
      {ctx.academy.logo ? (
        <img alt="" height={44} src={ctx.academy.logo} width={44} />
      ) : (
        initial(ctx.academy.name)
      )}
    </span>
  );
}

/** A line icon of the frame: decorative, the words beside it carry the meaning. */
function Ic({ d, className }: { d: string; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      focusable="false"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="16"
    >
      <path d={d} />
    </svg>
  );
}
const GLOBE =
  "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M2 12h20M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20";
const CHECK = "M20 6 9 17l-5-5";

/** A language name is written in its own script and direction (ui.md "Language switcher", Row). */
const dirOf = (l: SiteLocale) => (l === "ar" ? "rtl" : "ltr");

/**
 * The rows of a pick menu (ui.md "Language switcher", "Stacked items never touch"): links with
 * the native name in its own `lang` and `dir`; the current one has `aria-current`, a check at the
 * end and the slanted bar at the start, never colour alone. The branch switcher takes the same
 * classes (`v2-pick`, `v2-pick-list`) when a site gets one.
 */
function LanguageRows({ ctx, languages }: { ctx: V2Ctx; languages: SiteLocale[] }) {
  return (
    <ul className="v2-pick-list">
      {languages.map((l) => (
        <li key={l}>
          <a
            aria-current={l === ctx.locale ? "true" : undefined}
            href={localizeHref(ctx.page.path, l, ctx.fallback)}
            hrefLang={l}
            lang={l}
          >
            <span dir={dirOf(l)}>{LANGUAGE_NAMES[l]}</span>
            {l === ctx.locale ? <Ic className="v2-pick-check" d={CHECK} /> : null}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * Where you are (ui.md 5g.3 "Current place"): a header link to the page shown is the current page;
 * a link to a page the shown one sits under (`/programs` on `/programs/u10`) marks the section.
 * A link to a place on a page (`/#trial`) and the home page as a parent mark nothing.
 */
export function wherePage(href: string, path: string): "page" | "true" | undefined {
  if (href.includes("#") || !href.startsWith("/")) return undefined;
  if (href === path) return "page";
  return href !== "/" && path.startsWith(`${href}/`) ? "true" : undefined;
}

export function V2Header({ ctx, languages }: { ctx: V2Ctx; languages: SiteLocale[] }) {
  const { doc, page } = ctx;
  const a = doc.announcement;
  const isCurrent = (href: string) => (ctx.missing ? undefined : wherePage(href, page.path));
  // A choice only when there is one: a site in one language shows no language menu.
  const langs = languages.length > 1 ? languages : null;
  const links = doc.header.links.map((l, i) => (
    <li key={i}>
      <V2Link ctx={ctx} current={isCurrent(l.href)} link={l} />
    </li>
  ));
  return (
    <>
      {a && t(ctx, a.text) ? (
        <div className="v2-announce">
          <div className="v2-wrap">
            <span>{t(ctx, a.text)}</span>
            <V2Link ctx={ctx} link={a.link} />
          </div>
        </div>
      ) : null}
      <header className="v2-header">
        <div className="v2-wrap">
          <a className="v2-brand" href={localizeHref("/", ctx.locale, ctx.fallback)}>
            <Mark ctx={ctx} />
            <span className="v2-brand-name">{ctx.academy.name}</span>
          </a>
          {links.length ? (
            <nav aria-label={ctx.labels.headerNav} className="v2-nav">
              <ul>{links}</ul>
            </nav>
          ) : null}
          <div className="v2-header-tools">
            {langs ? (
              // The quiet trigger: a globe and the current language in its own name, never the
              // brand fill; the list floats below it, lined up with its end edge.
              <details className="v2-pick v2-langmenu">
                <summary>
                  <Ic d={GLOBE} />
                  <span className="v2-visually-hidden">{ctx.labels.languages} </span>
                  <span dir={dirOf(ctx.locale)} lang={ctx.locale}>
                    {LANGUAGE_NAMES[ctx.locale]}
                  </span>
                </summary>
                <nav aria-label={ctx.labels.languages}>
                  <LanguageRows ctx={ctx} languages={langs} />
                </nav>
              </details>
            ) : null}
            <V2Link className="v2-btn v2-btn--brand" ctx={ctx} link={doc.header.button} />
            {links.length || langs || doc.header.button ? (
              <details className="v2-menu">
                <summary>{ctx.v2.menu}</summary>
                {/* Phones get no floating menu: the languages are a group inside the phone menu. */}
                <div className="v2-menu-panel">
                  {links.length || doc.header.button ? (
                    <nav aria-label={ctx.labels.headerNav}>
                      <ul>
                        {links}
                        {doc.header.button ? (
                          <li>
                            <V2Link ctx={ctx} link={doc.header.button} />
                          </li>
                        ) : null}
                      </ul>
                    </nav>
                  ) : null}
                  {langs ? (
                    <nav aria-label={ctx.labels.languages}>
                      <LanguageRows ctx={ctx} languages={langs} />
                    </nav>
                  ) : null}
                </div>
              </details>
            ) : null}
          </div>
        </div>
      </header>
    </>
  );
}

export function V2Footer({ ctx, languages }: { ctx: V2Ctx; languages: SiteLocale[] }) {
  const { doc, page } = ctx;
  const year = ctx.now.getUTCFullYear();
  return (
    <footer className="v2-footer">
      <div className="v2-wrap">
        <div className="v2-footer-top">
          <div>
            <p className="v2-brand-name">{ctx.academy.name}</p>
            {t(ctx, doc.footer.tagline) ? <p>{t(ctx, doc.footer.tagline)}</p> : null}
          </div>
          {doc.footer.links.length ? (
            <nav aria-label={ctx.labels.footerNav}>
              <ul>
                {doc.footer.links.map((l, i) => (
                  <li key={i}>
                    <V2Link ctx={ctx} link={l} />
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
          {languages.length > 1 ? (
            <nav aria-label={ctx.labels.languages}>
              <ul>
                {languages.map((l) => (
                  <li key={l}>
                    <a
                      aria-current={l === ctx.locale ? "true" : undefined}
                      href={localizeHref(page.path, l, ctx.fallback)}
                      hrefLang={l}
                      lang={l}
                    >
                      <span dir={dirOf(l)}>{LANGUAGE_NAMES[l]}</span>
                      {l === ctx.locale ? <Ic className="v2-pick-check" d={CHECK} /> : null}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
        <div className="v2-footer-bottom">
          <span>
            © {year} {ctx.academy.name}
          </span>
          <span>{ctx.labels.poweredBy}</span>
        </div>
      </div>
    </footer>
  );
}

// --- sections ----------------------------------------------------------------------------------

function Head({
  ctx,
  title,
  intro,
  eyebrow,
  first,
}: {
  ctx: V2Ctx;
  title?: SiteText;
  intro?: SiteText;
  eyebrow?: string;
  first: boolean;
}) {
  const h = t(ctx, title);
  const p = t(ctx, intro);
  if (!h && !p && !eyebrow) return null;
  return (
    <div className="v2-section-head">
      {eyebrow ? <span className="v2-eyebrow">{eyebrow}</span> : null}
      {h ? first ? <h1 className="v2-h">{h}</h1> : <h2 className="v2-h">{h}</h2> : null}
      {p ? <p className="v2-muted">{p}</p> : null}
    </div>
  );
}

function Shell({
  s,
  className,
  children,
  label,
}: {
  s: PublicSiteSection;
  className?: string;
  children: ReactNode;
  label?: string;
}) {
  return (
    <section
      aria-label={label || undefined}
      className={`v2-section ${className ?? ""}`.trim()}
      data-section={s.id}
      data-spacing={s.spacing ?? "regular"}
      id={anchorId(s.anchor)}
    >
      {children}
    </section>
  );
}

/**
 * A list that can't load: the feedback family's neutral notice (owner, 19 Nov): the card with one
 * fine edge all round, the theme's corners, flat, an icon AND words; never a one-sided bar or a
 * grey band. Not an alert (only a danger notice is announced), so it stays a plain paragraph.
 */
function Unavailable({ ctx }: { ctx: V2Ctx }) {
  return (
    <p className="v2-notice v2-unavailable">
      <svg
        aria-hidden="true"
        className="v2-notice-ic"
        fill="none"
        focusable="false"
        height="16"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        viewBox="0 0 24 24"
        width="16"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4M12 8h.01" />
      </svg>
      <span>{ctx.v2.unavailable}</span>
    </p>
  );
}

/** A sport's name in the visited language, from the registry; null for a key it doesn't know. */
const sportName = (ctx: V2Ctx, key: string): string | null =>
  (REGISTRY_SPORTS as readonly string[]).includes(key)
    ? shareSportName(
        key as SportKey,
        ctx.locale === "ar" || ctx.locale === "ru" ? ctx.locale : "en",
      )
    : null;

const money = (ctx: V2Ctx, f: { amountMinor: number; currency: string; cadence: string | null }) =>
  `${formatMoney({ amountMinor: f.amountMinor, currency: f.currency }, ctx.locale)}${
    f.cadence ? ` ${ctx.v2.cadence[f.cadence as keyof V2Labels["cadence"]] ?? ""}` : ""
  }`.trim();

function Programme({
  ctx,
  item,
  register,
}: {
  ctx: V2Ctx;
  item: SiteLiveItem;
  register: SiteLink | null | undefined;
}) {
  const ages = agesLine(item.minAge, item.maxAge, {
    ages: ctx.v2.ages,
    agesTo: "",
    agesUpTo: ctx.v2.agesUpTo,
  });
  const days = daysLine(item.slots ?? [], ctx.locale);
  const meta = [ages, days].filter(Boolean).join(" · ");
  return (
    <li className="v2-card">
      <div aria-hidden="true" className="v2-card-top" />
      <div className="v2-card-body">
        {item.availability ? (
          <span className="v2-chip" data-tone={item.availability}>
            {ctx.v2.availability[item.availability]}
          </span>
        ) : null}
        <h3 className="v2-h">{t(ctx, item.label)}</h3>
        {meta ? <p className="v2-price">{meta}</p> : null}
        {t(ctx, item.description) ? <p className="v2-muted">{t(ctx, item.description)}</p> : null}
        {item.fee || register ? (
          <div className="v2-card-foot">
            {item.fee ? <span className="v2-price">{money(ctx, item.fee)}</span> : <span />}
            {register && item.availability !== "full" ? (
              // A card's own action is outlined: the fill is the one main action of a view (L10).
              <V2Link className="v2-btn v2-btn--outline" ctx={ctx} link={register} />
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function V2Section({ s, ctx, first }: { s: PublicSiteSection; ctx: V2Ctx; first: boolean }) {
  switch (s.kind) {
    case "hero": {
      const bg = s.background ?? "brand";
      const title = t(ctx, s.title);
      return (
        <section
          className="v2-hero"
          data-bg={bg}
          data-layout={s.layout ?? "start"}
          data-section={s.id}
          id={anchorId(s.anchor)}
        >
          {bg === "pattern" ? (
            <div aria-hidden="true" className="v2-bars">
              <span />
              <span />
              <span />
            </div>
          ) : null}
          <div className="v2-wrap">
            {t(ctx, s.eyebrow) ? (
              <span className="v2-hero-eyebrow">{t(ctx, s.eyebrow)}</span>
            ) : null}
            {first ? <h1 className="v2-h">{title}</h1> : <h2 className="v2-h">{title}</h2>}
            {t(ctx, s.subtitle) ? <p>{t(ctx, s.subtitle)}</p> : null}
            {s.cta || s.secondary ? (
              <div className="v2-actions">
                <V2Link
                  className={`v2-btn ${bg === "plain" ? "v2-btn--brand" : "v2-btn--light"}`}
                  ctx={ctx}
                  link={s.cta}
                />
                <V2Link className="v2-btn v2-btn--outline-light" ctx={ctx} link={s.secondary} />
              </div>
            ) : null}
          </div>
        </section>
      );
    }
    case "text":
      return (
        <Shell s={s}>
          <div className="v2-wrap v2-prose">
            <Head ctx={ctx} first={first} title={s.title} />
            {paragraphs(t(ctx, s.body)).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </Shell>
      );
    case "features": {
      const dark = s.tone === "dark";
      return (
        <Shell
          className={dark ? "v2-band" : s.tone === "brand" ? "v2-brand-band" : undefined}
          s={s}
        >
          <div className="v2-wrap">
            <Head ctx={ctx} first={first} intro={s.intro} title={s.title} />
            <ul className="v2-grid">
              {s.items.map((it, i) => (
                <li className="v2-card" key={i}>
                  <div className="v2-card-body">
                    <h3 className="v2-h">{t(ctx, it.title)}</h3>
                    {t(ctx, it.body) ? <p className="v2-muted">{t(ctx, it.body)}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Shell>
      );
    }
    case "numbers":
      return (
        <Shell className="v2-numbers" s={s}>
          <div className="v2-wrap">
            {first ? <h1 className="v2-visually-hidden">{t(ctx, ctx.page.title)}</h1> : null}
            <ul>
              {s.items.map((it, i) => (
                <li key={i}>
                  <span className="v2-number">{t(ctx, it.value)}</span>
                  <span className="v2-muted">{t(ctx, it.label)}</span>
                </li>
              ))}
            </ul>
          </div>
        </Shell>
      );
    case "faq":
      return (
        <Shell s={s}>
          <div className="v2-wrap v2-faq">
            <Head ctx={ctx} first={first} title={s.title} />
            {s.items.map((it, i) => (
              <details key={i}>
                <summary>{t(ctx, it.question)}</summary>
                {paragraphs(t(ctx, it.answer)).map((p, j) => (
                  <p key={j}>{p}</p>
                ))}
              </details>
            ))}
          </div>
        </Shell>
      );
    case "cta": {
      const tone = s.tone ?? "brand";
      return (
        <Shell
          className={`v2-cta ${tone === "dark" ? "v2-band" : tone === "brand" ? "v2-brand-band" : ""}`}
          s={s}
        >
          <div className="v2-wrap">
            <div>
              {first ? (
                <h1 className="v2-h">{t(ctx, s.title)}</h1>
              ) : (
                <h2 className="v2-h">{t(ctx, s.title)}</h2>
              )}
              {t(ctx, s.body) ? <p>{t(ctx, s.body)}</p> : null}
            </div>
            <div className="v2-actions">
              <V2Link
                className={`v2-btn ${tone === "plain" ? "v2-btn--brand" : "v2-btn--light"}`}
                ctx={ctx}
                link={s.link}
              />
              <V2Link className="v2-btn v2-btn--outline-light" ctx={ctx} link={s.secondary} />
            </div>
          </div>
        </Shell>
      );
    }
    case "contact": {
      const address = joinParts(
        [t(ctx, s.address), t(ctx, s.city), t(ctx, s.region), s.postalCode ?? ""],
        ctx.locale,
      );
      const directions = address ? directionsUrl({ address }) : null;
      const social = (s.social ?? []).flatMap((u) => httpsUrl(u) ?? []);
      return (
        <Shell s={s}>
          <div className="v2-wrap">
            <Head ctx={ctx} first={first} title={s.title} />
            <dl className="v2-contact">
              {address ? (
                <>
                  <dt>{ctx.v2.visit}</dt>
                  <dd>
                    {address}
                    {directions ? (
                      <>
                        {" · "}
                        <a href={directions} rel={OUTBOUND_REL} target="_blank">
                          {ctx.v2.directions}
                          <span className="v2-visually-hidden"> {ctx.v2.newTab}</span>
                        </a>
                      </>
                    ) : null}
                  </dd>
                </>
              ) : null}
              {s.phone ? (
                <>
                  <dt>{ctx.labels.phone}</dt>
                  <dd>
                    <a dir="ltr" href={`tel:${s.phone.replace(/[^0-9+]/g, "")}`}>
                      {s.phone}
                    </a>
                  </dd>
                </>
              ) : null}
              {s.email ? (
                <>
                  <dt>{ctx.labels.email}</dt>
                  <dd>
                    <a href={`mailto:${s.email}`}>{s.email}</a>
                  </dd>
                </>
              ) : null}
              {social.length ? (
                <>
                  <dt>{ctx.v2.follow}</dt>
                  <dd>
                    {social.map((u, i) => (
                      <span key={u}>
                        {i ? " · " : ""}
                        <a dir="ltr" href={u} rel={`${OUTBOUND_REL} me`} target="_blank">
                          {u.replace(/^https:\/\/(www\.)?/i, "").replace(/\/$/, "")}
                          <span className="v2-visually-hidden"> {ctx.v2.newTab}</span>
                        </a>
                      </span>
                    ))}
                  </dd>
                </>
              ) : null}
            </dl>
          </div>
        </Shell>
      );
    }
    case "events":
      // The typed events (v1) keep their own renderer in the new look: see V2TypedEvents.
      return <V2TypedEvents ctx={ctx} first={first} s={s} />;
    case "programmes": {
      const items = liveItems(ctx.live, s.id);
      return (
        <Shell s={s}>
          <div className="v2-wrap">
            <Head ctx={ctx} first={first} intro={s.intro} title={s.title} />
            {items === null ? (
              <Unavailable ctx={ctx} />
            ) : (
              <ul className="v2-grid">
                {items.map((it) => (
                  <Programme ctx={ctx} item={it} key={it.key} register={s.register} />
                ))}
              </ul>
            )}
          </div>
        </Shell>
      );
    }
    case "schedule": {
      const items = liveItems(ctx.live, s.id);
      const table = items ? scheduleTable(items, ctx.locale, ctx.fallback, s.weekStart) : null;
      return (
        <Shell s={s}>
          <div className="v2-wrap">
            <Head ctx={ctx} first={first} title={s.title} />
            {!table ? (
              <Unavailable ctx={ctx} />
            ) : !table.rows.length ? (
              <p className="v2-muted">{ctx.v2.scheduleNone}</p>
            ) : (
              <>
                <div className="v2-table-wrap">
                  <table className="v2-table">
                    <caption className="v2-visually-hidden">{ctx.v2.scheduleCaption}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{ctx.v2.group}</th>
                        {table.days.map((d) => (
                          <th key={d} scope="col">
                            {weekdayName(d, ctx.locale)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((r) => (
                        <tr key={r.key}>
                          <th scope="row">{r.label}</th>
                          {r.cells.map((c, i) => (
                            <td className={c ? undefined : "v2-rest"} key={i}>
                              {c ? c.join(", ") : ctx.v2.rest}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="v2-groups">
                  {table.rows.map((r, i) => (
                    <details key={r.key} open={i === 0}>
                      <summary>{r.label}</summary>
                      <ul>
                        {table.days.flatMap((d, j) =>
                          r.cells[j]
                            ? [
                                <li key={d}>
                                  <span>{weekdayName(d, ctx.locale, "long")}</span>
                                  <span>{r.cells[j]!.join(", ")}</span>
                                </li>,
                              ]
                            : [],
                        )}
                      </ul>
                    </details>
                  ))}
                </div>
              </>
            )}
          </div>
        </Shell>
      );
    }
    case "trials": {
      const items = liveItems(ctx.live, s.id);
      return (
        <Shell s={s}>
          <div className="v2-wrap">
            <Head ctx={ctx} first={first} title={s.title} />
            {items === null ? (
              <Unavailable ctx={ctx} />
            ) : items.length === 0 ? (
              <p className="v2-muted">{ctx.v2.noTrials}</p>
            ) : (
              <ul className="v2-list">
                {items.map((it) => {
                  const d = dateBlock(it.startsAt!, ctx.locale);
                  const where = [whenLine(it.startsAt!, it.endsAt!, ctx.locale), t(ctx, it.place)]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <li className="v2-trial" key={it.key}>
                      <span className="v2-date">
                        <span>{d.month}</span>
                        <strong>{d.day}</strong>
                      </span>
                      <div className="v2-trial-body">
                        <h3>{t(ctx, it.label)}</h3>
                        <p className="v2-muted">
                          <time dateTime={it.startsAt}>{where}</time>
                        </p>
                        {it.bookable ? <span className="v2-chip">{ctx.v2.bookable}</span> : null}
                      </div>
                      {it.bookable ? (
                        // One per row, so outlined: the fill is the view's one main action (L10).
                        <V2Link className="v2-btn v2-btn--outline" ctx={ctx} link={s.booking} />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Shell>
      );
    }
    case "fees": {
      const items = liveItems(ctx.live, s.id);
      return (
        <Shell s={s}>
          <div className="v2-wrap">
            <Head ctx={ctx} first={first} title={s.title} />
            {items === null ? (
              <Unavailable ctx={ctx} />
            ) : (
              <ul className="v2-grid">
                {items.map((it) => (
                  <li className="v2-card" key={it.key}>
                    <div className="v2-card-body">
                      <h3 className="v2-h">{t(ctx, it.label)}</h3>
                      {it.fee ? <p className="v2-price">{money(ctx, it.fee)}</p> : null}
                      {t(ctx, it.description) ? (
                        <p className="v2-muted">{t(ctx, it.description)}</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {t(ctx, s.note) ? <p className="v2-note v2-muted">{t(ctx, s.note)}</p> : null}
          </div>
        </Shell>
      );
    }
    case "branches": {
      const items = liveItems(ctx.live, s.id);
      return (
        <Shell s={s}>
          <div className="v2-wrap">
            <Head ctx={ctx} first={first} title={s.title} />
            {items === null ? (
              <Unavailable ctx={ctx} />
            ) : (
              <ul className="v2-grid">
                {items.map((it) => {
                  const address = t(ctx, it.address);
                  const directions = directionsUrl({ address, location: it.location ?? null });
                  const sports = sportNames(it.sports, (k) => sportName(ctx, k));
                  return (
                    <li className="v2-card" key={it.key}>
                      <div className="v2-card-body">
                        <h3 className="v2-h">{t(ctx, it.label)}</h3>
                        {sports.length ? (
                          <ul aria-label={ctx.v2.sports} className="v2-chips">
                            {sports.map((n) => (
                              <li className="v2-chip" key={n}>
                                {n}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {address ? <p>{address}</p> : null}
                        {directions ? (
                          <a
                            className="v2-tap"
                            href={directions}
                            rel={OUTBOUND_REL}
                            target="_blank"
                          >
                            {ctx.v2.directions}
                            <span className="v2-visually-hidden"> {ctx.v2.newTab}</span>
                          </a>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Shell>
      );
    }
    default:
      // A kind this renderer doesn't know yet: skip, never guess.
      return null;
  }
}

function V2TypedEvents({
  s,
  ctx,
  first,
}: {
  s: Extract<PublicSiteSection, { kind: "events" }>;
  ctx: V2Ctx;
  first: boolean;
}) {
  // A day of slack, as v1's `upcomingSiteEvents`: an event's time is the venue's local time.
  const now = new Date(ctx.now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const items = s.items
    .filter((e) => e.endsAt.slice(0, 10) >= now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return (
    <Shell s={s}>
      <div className="v2-wrap">
        <Head ctx={ctx} first={first} title={s.title} />
        {items.length === 0 ? <p className="v2-muted">{ctx.labels.eventsNone}</p> : null}
        <ul className="v2-list">
          {items.map((e, i) => {
            const d = dateBlock(e.startsAt, ctx.locale);
            const where = [whenLine(e.startsAt, e.endsAt, ctx.locale), t(ctx, e.venue)]
              .filter(Boolean)
              .join(" · ");
            return (
              <li className="v2-trial" key={i}>
                <span className="v2-date">
                  <span>{d.month}</span>
                  <strong>{d.day}</strong>
                </span>
                <div className="v2-trial-body">
                  <h3>{t(ctx, e.title)}</h3>
                  <p className="v2-muted">
                    <time dateTime={e.startsAt}>{where}</time>
                  </p>
                  {t(ctx, e.description) ? <p>{t(ctx, e.description)}</p> : null}
                  {e.cancelled ? <strong>{ctx.labels.eventCancelled}</strong> : null}
                  {e.price ? (
                    <span className="v2-price">
                      {e.price.amountMinor === 0
                        ? ctx.labels.eventFree
                        : formatMoney(e.price, ctx.locale)}
                    </span>
                  ) : null}
                </div>
                {e.bookingUrl && !e.cancelled ? (
                  // One per row, so outlined: the fill is the view's one main action (L10).
                  <V2Link
                    className="v2-btn v2-btn--outline"
                    ctx={ctx}
                    link={{ label: { [ctx.locale]: ctx.labels.eventBook }, href: e.bookingUrl }}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </Shell>
  );
}

/** Sections of a page, in order; the first one carries the page's h1. */
export function V2Main({ ctx }: { ctx: V2Ctx }) {
  const first = ctx.page.sections[0];
  const firstHasHeading =
    !!first &&
    ("title" in first ? !!t(ctx, first.title as SiteText | undefined) : false) &&
    first.kind !== "numbers";
  return (
    <main id="content">
      {firstHasHeading ? null : <h1 className="v2-visually-hidden">{t(ctx, ctx.page.title)}</h1>}
      {ctx.page.sections.map((s, i) => (
        <V2Section ctx={ctx} first={i === 0 && firstHasHeading} key={s.id} s={s} />
      ))}
    </main>
  );
}
