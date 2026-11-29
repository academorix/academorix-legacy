/**
 * Ads connector (`/pricing/add-ons/ads-connector`, boards LandAddOnAdsConnectorV2P1 to P3, 29 Nov).
 * Boost on Meta from the academy's own ad account; the add-on is off sale, so the page is Coming
 * (the shell draws the Coming chip and the notify button). Its own parts:
 *
 *   AdsHero      paper stage. The headline beside the capsule, then the New boost drawer at its
 *                audience step (the area around the venue, the locked under-18 row) beside the
 *                advert's preview. Static: the drawer is a picture of the step, its words live text.
 *   AdsSteps     how a boost works: four steps, each with its small live part (the connected Meta
 *                card, the four things to promote, the photo-consent check, a boost's results).
 *   AdsChannels  works with Meta today; Google Ads and TikTok as Coming (no other channel).
 *   AdsMoney     who pays whom: ad spend to Meta from the academy's own account; Academorix never
 *                holds ad money.
 *   AdsLeaves    a Night stage: what is sent, what is never sent, lead forms (Meta only).
 *   AdsConsent   the wording an adult reads before saying yes.
 *
 * Shared parts are in `../shared`. CSS: `styles/land/addons-developer-tools.css`, every class `.ao-ad-`.
 * Every state is a word with a mark (`ToneChip`), never colour alone.
 */
import {
  ArrowRight,
  Check,
  CreditCard,
  House,
  Link,
  Lock,
  MapPin,
  Person,
  ShieldCheck,
  Xmark,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  AoAdsChannelsSection,
  AoAdsConsentSection,
  AoAdsHeroSection,
  AoAdsLeavesSection,
  AoAdsMoneySection,
  AoAdsStepsSection,
} from "@/lib/marketing/content";

import { Head } from "../../../kit/base";
import type { SectionProps } from "../../types";
import { AddOnHeroShell } from "../shared/hero";
import { ToneChip } from "../tone";

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function AdsHero({ section: s, site }: SectionProps<AoAdsHeroSection>) {
  const b = s.boost;
  return (
    <AddOnHeroShell className="ao-ad-hero" section={s} site={site}>
      <div className="ld-wrap">
        <figure aria-label={s.alt} className="ao-ad-stage" role="img">
          <div aria-hidden="true" className="ao-ad-drawer">
            <header className="ao-ad-dhead">
              <b>{b.title}</b>
              <small>{b.crumb}</small>
            </header>
            <ol className="ao-ad-steps">
              {b.steps.map((step, i) => (
                <li className={cn(i < b.current && "done", i === b.current && "now")} key={step}>
                  <span className="ao-ad-sn">{i < b.current ? <Check /> : i + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
            <p className="ao-ad-q">{b.question}</p>
            <div className="ao-ad-row">
              <span className="ao-ad-ri">
                <MapPin />
              </span>
              <span>
                <b>{b.area.title}</b>
                <small>{b.area.note}</small>
              </span>
            </div>
            <div className="ao-ad-row ao-ad-lock">
              <span className="ao-ad-ri">
                <Lock />
              </span>
              <span>
                <b>{b.lock.title}</b>
                <small>{b.lock.note}</small>
              </span>
              <ToneChip mark="none" tone="none">
                <Lock aria-hidden="true" />
                {b.lock.chip}
              </ToneChip>
            </div>
          </div>
          <div aria-hidden="true" className="ao-ad-ad">
            <header>
              <span className="ao-ad-av">
                <House />
              </span>
              <span>
                <b>{b.ad.academy}</b>
                <small>{b.ad.sponsored}</small>
              </span>
            </header>
            <p>{b.ad.text}</p>
            <span className="ao-ad-pic" />
            <footer>
              <span>
                <small dir="ltr">{b.ad.host}</small>
                <b>{b.ad.headline}</b>
              </span>
              <span className="ao-ad-cta">{b.ad.cta}</span>
            </footer>
          </div>
          <figcaption className="ao-ad-cap">{b.caption}</figcaption>
        </figure>
      </div>
    </AddOnHeroShell>
  );
}

/* ─── how a boost works ─────────────────────────────────────────────────────────────────── */

export function AdsSteps({ section: s }: SectionProps<AoAdsStepsSection>) {
  const id = `${s._key}-h`;
  const parts = [
    <div className="ao-ad-mini" key="connect">
      <span className="ao-ad-mrow">
        <b>{s.connect.name}</b>
        <ToneChip tone="ok">{s.connect.chip}</ToneChip>
      </span>
      <small>{s.connect.sub}</small>
      <small>{s.connect.line}</small>
    </div>,
    <div className="ao-ad-mini" key="promote">
      <b>{s.promote.question}</b>
      <span className="ao-ad-opts">
        {s.promote.options.map((o, i) => (
          <span className={cn("ao-ad-opt", i === 2 && "on")} key={o}>
            {o}
          </span>
        ))}
      </span>
    </div>,
    <div className="ao-ad-mini" key="consent">
      <b>{s.consent.title}</b>
      <ul>
        {s.consent.rows.map((r) => (
          <li key={r.name}>
            <span>{r.name}</span>
            <ToneChip tone={r.ok ? "ok" : "bad"}>{r.state}</ToneChip>
          </li>
        ))}
      </ul>
    </div>,
    <div className="ao-ad-mini" key="results">
      <span className="ao-ad-mrow">
        <b>{s.results.name}</b>
        <ToneChip tone="ok">{s.results.chip}</ToneChip>
      </span>
      <dl className="ao-ad-stats">
        {s.results.stats.map((st) => (
          <div key={st.label}>
            <dt>{st.label}</dt>
            <dd>{st.value}</dd>
          </div>
        ))}
      </dl>
    </div>,
  ];
  return (
    <section aria-labelledby={id} className="ld-sec ao-ad-how" id={s.anchor ?? "how"}>
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
        <ol className="ao-ad-four">
          {s.steps.map((step, i) => (
            <li className="ao-ad-step" key={step.title}>
              <div aria-hidden="true">{parts[i]}</div>
              <span className="ao-ad-num">{i + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ─── works with ────────────────────────────────────────────────────────────────────────── */

export function AdsChannels({ section: s }: SectionProps<AoAdsChannelsSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-ad-works" id={s.anchor ?? "channels"}>
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
        <div className="ao-ad-wgrid">
          <div className="ao-ad-card ao-ad-meta">
            <h3>{s.meta.name}</h3>
            <p>{s.meta.text}</p>
            <small>{s.meta.note}</small>
          </div>
          <div className="ao-ad-card ao-ad-others">
            <h3>{s.others.title}</h3>
            <ul>
              {s.others.items.map((it) => (
                <li key={it.name}>
                  <span>{it.name}</span>
                  <ToneChip mark="minus" tone="none">
                    {it.chip}
                  </ToneChip>
                </li>
              ))}
            </ul>
            <small>{s.others.note}</small>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ─── your money ────────────────────────────────────────────────────────────────────────── */

export function AdsMoney({ section: s }: SectionProps<AoAdsMoneySection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-ad-money" id={s.anchor ?? "money"}>
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title} />
        <figure aria-label={s.alt} className="ao-ad-flowmap" role="img">
          <div aria-hidden="true" className="ao-ad-node">
            <span className="ao-ad-ri">
              <House />
            </span>
            <b>{s.academy.title}</b>
            <small>{s.academy.text}</small>
          </div>
          <ul aria-hidden="true" className="ao-ad-lines">
            {s.lines.map((l) => (
              <li key={l.title}>
                <b>{l.title}</b>
                <small>{l.text}</small>
                <ArrowRight className="ao-ad-arrow" />
              </li>
            ))}
          </ul>
          <div aria-hidden="true" className="ao-ad-node">
            <span className="ao-ad-ri">
              <CreditCard />
            </span>
            <b>{s.payee.title}</b>
            <small>{s.payee.text}</small>
          </div>
          <div aria-hidden="true" className="ao-ad-node ao-ad-nohold">
            <span className="ao-ad-ri">
              <Xmark />
            </span>
            <b>{s.never.title}</b>
            <small>{s.never.text}</small>
          </div>
        </figure>
      </div>
    </section>
  );
}

/* ─── what leaves ───────────────────────────────────────────────────────────────────────── */

export function AdsLeaves({ section: s }: SectionProps<AoAdsLeavesSection>) {
  const id = `${s._key}-h`;
  const sent = s.sent;
  const never = s.never;
  const neverIcons = [Person, ShieldCheck, MapPin];
  const sentIcons = [Lock, Lock, Link];
  return (
    <section
      aria-labelledby={id}
      className="ld-sec ld-band dark ao-ad-leaves"
      id={s.anchor ?? "leaves"}
    >
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
        <div className="ao-ad-two">
          <div aria-label={s.sentAlt} className="ao-ad-card ao-ad-sent" role="group">
            <span className="ao-ad-tag">
              <Check aria-hidden="true" />
              {sent.tag}
            </span>
            <h3>{sent.title}</h3>
            <ul>
              {sent.items.map((it, i) => {
                const I = sentIcons[i] ?? Lock;
                return (
                  <li key={it.title}>
                    <span aria-hidden="true" className="ao-ad-ic">
                      <I />
                    </span>
                    <span>
                      <b>{it.title}</b>
                      <span>{it.text}</span>
                      {it.code ? <code>{it.code}</code> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div aria-label={s.neverAlt} className="ao-ad-card ao-ad-never" role="group">
            <span className="ao-ad-tag">
              <Xmark aria-hidden="true" />
              {never.tag}
            </span>
            <h3>{never.title}</h3>
            <ul>
              {never.items.map((it, i) => {
                const I = neverIcons[i] ?? Person;
                return (
                  <li key={it.title}>
                    <span aria-hidden="true" className="ao-ad-ic">
                      <I />
                    </span>
                    <span>
                      <b>{it.title}</b>
                      <span>{it.text}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <div className="ao-ad-extra">
          <h3>{s.extra.title}</h3>
          <p>{s.extra.text}</p>
        </div>
      </div>
    </section>
  );
}

/* ─── consent ───────────────────────────────────────────────────────────────────────────── */

export function AdsConsent({ section: s }: SectionProps<AoAdsConsentSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ao-ad-volt" id={s.anchor ?? "consent"}>
      <div className="ld-wrap ao-ad-cgrid">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
        <figure className="ao-ad-quote">
          <span aria-hidden="true" className="ao-ad-qm" />
          <blockquote>{s.quote}</blockquote>
          <figcaption>
            <span className="ao-ad-qtag">{s.tag}</span>
            <span>{s.source}</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
