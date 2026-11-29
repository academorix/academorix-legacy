/**
 * Ads connector (`/pricing/add-ons/ads-connector`, boards LandAddOnAdsConnectorP1 / P2 and the three
 * phone parts). Live on day one. Its own parts:
 *
 *   AdsHero      paper stage. The headline beside the price capsule, then one wide flow: four Trial
 *                booked events travel their lanes. The two lanes of an adult who said yes (a
 *                guardian, an adult athlete) light their line, the consent gate door opens for each
 *                as the token arrives, "Hashed here" appears, the token carries on and the Meta and
 *                Google boxes (both Planned) pop in. The two lanes without a yes stop at the closed
 *                lock, fade to a ghost and "Not sent" appears. Loops while on screen (`LoopStage`:
 *                pauses on hover, focus, a hidden tab; restarts on return), no numbers.
 *   AdsLeaves    a Night stage: what is sent, what is never sent, lead forms.
 *   AdsConsent   the lime stage (ink type): the wording an adult reads before saying yes.
 *
 * Shared parts are in `../shared`. CSS: `styles/land/addons-developer-tools.css`, every class `.ao-ad-`.
 */
import {
  Hashtag,
  Link,
  Lock,
  Person,
  ShieldCheck,
  Check,
  Xmark,
  Calendar,
  MapPin,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoAdsConsentSection,
  AoAdsHeroSection,
  AoAdsLeavesSection,
} from "@/lib/marketing/content";

import { Head } from "../../../kit/base";
import { legalLangAttrs } from "@/lib/marketing/content/legal-text";
import { LoopStage } from "../../../kit/loop-stage";
import type { SectionProps } from "../../types";
import { AddOnHeroShell } from "../shared/hero";
import { ToneChip } from "../tone";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function AdsHero({ section: s, site }: SectionProps<AoAdsHeroSection>) {
  const f = s.flow;
  // the index among the adult-said-yes lanes, for each lane
  const yesAt = f.lanes.map((_, n) => f.lanes.slice(0, n + 1).filter((x) => x.yes).length - 1);
  return (
    <AddOnHeroShell className="ao-ad-hero" section={s} site={site}>
      <div className="ld-wrap">
        <LoopStage aria-label={s.alt} className="ao-ad-flow" every={7000} role="img">
          <div aria-hidden="true" className="contents">
            <span className="ao-ad-gatelab">
              <Lock />
              {f.gate}
            </span>
            <div className="ao-ad-lanes">
              <i className="ao-ad-pillar" />
              {f.lanes.map((l, i) => {
                const target = l.yes ? f.targets[yesAt[i]] : undefined;
                return (
                  <div
                    className={cn("ao-ad-lane", l.yes ? "yes" : "no")}
                    key={l.who}
                    style={{ "--i": i } as Vars}
                  >
                    <span className="ao-ad-ev">
                      <span className="ao-ad-evi">
                        <Calendar />
                      </span>
                      <span>
                        <b>{f.event}</b>
                        <small>{l.who}</small>
                      </span>
                    </span>
                    <span className="ao-ad-l1">
                      <i className="ao-ad-line" />
                      <i className="ao-ad-tok" />
                    </span>
                    <span className="ao-ad-door">
                      {l.yes ? <i className="ao-ad-open" /> : <Lock />}
                    </span>
                    <span className="ao-ad-l2">
                      {l.yes ? (
                        <>
                          <i className="ao-ad-line" />
                          <span className="ao-ad-hashed">
                            <Hashtag />
                            {f.hashed}
                          </span>
                          {target ? (
                            <span className="ao-ad-target">
                              <b>{target.name}</b>
                              <ToneChip mark="none" tone="none">
                                {target.state}
                              </ToneChip>
                              <small>{target.note}</small>
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="ao-ad-ns">
                          <Xmark />
                          {f.notSent}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="ao-ad-foot">{f.foot}</p>
          </div>
        </LoopStage>
      </div>
    </AddOnHeroShell>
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

export function AdsConsent({ section: s, site }: SectionProps<AoAdsConsentSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ao-ad-volt" id={s.anchor ?? "consent"}>
      <div className="ld-wrap ao-ad-cgrid">
        <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
        <figure className="ao-ad-quote">
          <span aria-hidden="true" className="ao-ad-qm" />
          <blockquote {...legalLangAttrs(site.locale)}>{s.quote}</blockquote>
          <figcaption>
            <span className="ao-ad-qtag">{s.tag}</span>
            <span>{s.source}</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
