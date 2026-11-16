/**
 * The directory page `/integrations` (board LandIntegrations, canvas v21-4): the hero with the
 * hub of real logos, the filterable directory, the controls every connection shares and what to
 * do when a tool is not listed. Providers, categories and statuses come from the catalogue
 * (./catalogue.ts); the words from the page document.
 */
import type { CSSProperties } from "react";

import type {
  IntegrationsControlsSection,
  IntegrationsDirectorySection,
  IntegrationsHeroSection,
  IntegrationsReachSection,
} from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { More, Picto } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import {
  INTEGRATION_DIRECTORY,
  countByStatus,
  integrationBySlug,
  type IntegrationEntry,
} from "./catalogue";
import { DirectoryFilter } from "./directory-filter";
import { EntryStatus, MarkedHeading, SlashLabel, fill, variantFor, wordsOf } from "./parts";
import { ProviderTile } from "./provider-mark";

/* ─── The hub's drawing (board LandIntegrations, a 700 x 640 field) ───────────────────────── */

const HUB_W = 700;
const HUB_H = 640;
/** Where each provider sits, in % of the field, as the board places it. */
const HUB_AT: Readonly<Record<string, readonly [number, number]>> = {
  stripe: [12.86, 29.69],
  zapier: [35.71, 15.62],
  intercom: [64.29, 15.62],
  "google-calendar": [87.86, 29.69],
  twilio: [8.57, 51.56],
  whatsapp: [13.57, 68.75],
  resend: [30.71, 82.03],
  quickbooks: [47.14, 87.5],
  xero: [62.86, 87.5],
  odoo: [78.57, 82.03],
  meta: [91.43, 51.56],
  tiktok: [87.14, 68.75],
};
/** Where a group's label sits, beside the provider it is drawn by. */
const LABEL_AT: Readonly<Record<string, readonly [number, number]>> = {
  stripe: [12.86, 20],
  zapier: [35.71, 5.94],
  intercom: [64.29, 5.94],
  "google-calendar": [87.86, 20],
  twilio: [10, 41.88],
  xero: [62.86, 96.25],
  meta: [89.29, 41.88],
};
/** A line leaves the ring this far from the centre and stops this far short of the logo. */
const RING_GAP = 54;
const NODE_GAP = 38;
/** The lime pulse on a live line, as a share of the line from the ring. */
const PULSE_AT = 0.58;

const pct = (n: number) => `${n.toFixed(3)}%`;

/** One spoke from the ring to a provider: its start, length and angle in the field. */
function spoke([x, y]: readonly [number, number]) {
  const cx = HUB_W / 2;
  const cy = HUB_H / 2;
  const nx = (x / 100) * HUB_W;
  const ny = (y / 100) * HUB_H;
  const d = Math.hypot(nx - cx, ny - cy);
  const ux = (nx - cx) / d;
  const uy = (ny - cy) / d;
  const sx = cx + ux * RING_GAP;
  const sy = cy + uy * RING_GAP;
  const len = d - RING_GAP - NODE_GAP;
  return {
    line: {
      "--x": pct((sx / HUB_W) * 100),
      "--y": pct((sy / HUB_H) * 100),
      "--l": pct((len / HUB_W) * 100),
      "--a": `${((Math.atan2(uy, ux) * 180) / Math.PI).toFixed(2)}deg`,
    } as CSSProperties,
    pulse: {
      "--x": pct(((sx + ux * len * PULSE_AT) / HUB_W) * 100),
      "--y": pct(((sy + uy * len * PULSE_AT) / HUB_H) * 100),
    } as CSSProperties,
  };
}

const at = ([x, y]: readonly [number, number]) =>
  ({ "--x": pct(x), "--y": pct(y) }) as CSSProperties;

/** `integrationsHero` — words beside the hub of real logos, then three points. */
export function IntegrationsHero({ section, doc }: SectionProps<IntegrationsHeroSection>) {
  const words = wordsOf(doc);
  const id = section.anchor ?? section._key;
  const actions = [section.primary, section.secondary].filter((a): a is NonNullable<typeof a> =>
    Boolean(a),
  );
  const groups = section.groups.map((g) => {
    const entries = g.providers
      .map((slug) => integrationBySlug(slug))
      .filter((e): e is IntegrationEntry => Boolean(e));
    return { ...g, entries, live: entries.some((e) => e.status === "live") };
  });
  const nodes = groups.flatMap((g) => g.entries).filter((e) => HUB_AT[e.slug]);
  return (
    <section aria-labelledby={`${id}-heading`} className="ig-sec ig-hero" id={id}>
      <div className="ld-wrap">
        <div className="ig-hero-grid">
          <div className="flex min-w-0 flex-col items-start gap-6">
            <SlashLabel>
              <b>{section.eyebrow}</b>
              <span aria-hidden="true">·</span>
              <span>{fill(section.summary, { count: INTEGRATION_DIRECTORY.length })}</span>
            </SlashLabel>
            <MarkedHeading
              as="h1"
              className="ig-h1"
              id={`${id}-heading`}
              mark={section.titleMark}
              title={section.title}
            />
            <p className="ig-lead">{section.body}</p>
            <Actions>
              {actions.map((a, i) => (
                <Cta key={a.href + a.label} href={a.href} size="lg" variant={variantFor(a.href, i)}>
                  {a.label}
                </Cta>
              ))}
            </Actions>
          </div>
          <div className="ig-hub">
            <div aria-label={section.hubLabel} className="hb-d" role="group">
              <span aria-hidden="true" className="hb-lines">
                {nodes.map((e) => {
                  const s = spoke(HUB_AT[e.slug]!);
                  return (
                    <span key={e.slug}>
                      <i className={`hb-ln ${e.status}`} style={s.line} />
                      {e.status === "live" ? <i className="hb-pulse" style={s.pulse} /> : null}
                    </span>
                  );
                })}
              </span>
              <span aria-hidden="true" className="hb-ring">
                <i />
              </span>
              <ul className="hb-nodes">
                {nodes.map((e) => (
                  <li key={e.slug} className={`hb-n ${e.status}`} style={at(HUB_AT[e.slug]!)}>
                    <ProviderTile entry={e} size="sm" className="hb-lg" />
                    <b>{e.name}</b>
                    {e.status === "coming" ? (
                      <EntryStatus entry={e} words={words} />
                    ) : (
                      <span className="sr-only">{words?.live}</span>
                    )}
                  </li>
                ))}
              </ul>
              {groups.map((g) => {
                const anchor = g.entries.find((e) => LABEL_AT[e.slug]);
                return anchor ? (
                  <span
                    key={g.label}
                    aria-hidden="true"
                    className="hb-g"
                    style={at(LABEL_AT[anchor.slug]!)}
                  >
                    {g.label}
                  </span>
                ) : null;
              })}
            </div>
            <div className="hb-p">
              <span aria-hidden="true" className="hb-ring hb-ph-sym">
                <i />
              </span>
              <ol aria-label={section.hubLabel} className="hb-rows">
                {groups.map((g) => (
                  <li key={g.label} className={`hb-r ${g.live ? "live" : "coming"}`}>
                    <span className="hb-rh">
                      {g.live ? <i aria-hidden="true" className="hb-dot" /> : null}
                      <span className="hb-g2">{g.label}</span>
                      {g.live ? null : <EntryStatus entry={{ status: "coming" }} words={words} />}
                    </span>
                    <ul>
                      {g.entries.map((e) => (
                        <li key={e.slug}>
                          <ProviderTile entry={e} size="xs" className="hb-lg" />
                          <b>{e.name}</b>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </div>
            <p className="ig-key">
              <span>
                <i aria-hidden="true" className="kl" />
                {fill(section.liveKey, { count: countByStatus("live") })}
              </span>
              <span>
                <i aria-hidden="true" className="ks" />
                {fill(section.comingKey, { count: countByStatus("coming") })}
              </span>
              <span>{section.worksWith}</span>
            </p>
          </div>
        </div>
        <ul aria-label={section.pointsLabel} className="ig-points">
          {section.points.map((p) => (
            <li key={p.title}>
              <Icon className="ig-points-ic" name={p.icon} />
              <b>{p.title}</b>
              <span>{p.body}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** `integrationsDirectory` — the filter panel and the provider cards, category by category. */
export function IntegrationsDirectory({
  section,
  doc,
}: SectionProps<IntegrationsDirectorySection>) {
  const id = section.anchor ?? section._key;
  return (
    <section className="ig-sec ig-dir" id={id}>
      <div className="ld-wrap">
        <DirectoryFilter section={section} words={wordsOf(doc)} />
      </div>
    </section>
  );
}

/** `integrationsControls` — the controls every connection shares, beside the connector page. */
export function IntegrationsControls({ section, site }: SectionProps<IntegrationsControlsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ig-sec" id={id}>
      <div className="ld-wrap ig-ctl">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? (
            <SlashLabel>
              <b>{section.eyebrow}</b>
            </SlashLabel>
          ) : null}
          <MarkedHeading
            className="ig-h2"
            id={`${id}-heading`}
            mark={section.titleMark}
            title={section.title}
          />
          <ul className="ld-checks">
            {section.checks.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
        <Shot
          className="min-w-0"
          shot={section.shot}
          sizes="(max-width: 899px) 92vw, 680px"
          words={site.settings.land.status}
        />
      </div>
    </section>
  );
}

/** `integrationsReach` — when a tool is not listed: webhooks, the API, or ask. */
export function IntegrationsReach({ section, doc }: SectionProps<IntegrationsReachSection>) {
  const words = wordsOf(doc);
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ig-sec" id={id}>
      <div className="ld-wrap">
        <div className="ig-sechead">
          {section.eyebrow ? (
            <SlashLabel>
              <b>{section.eyebrow}</b>
            </SlashLabel>
          ) : null}
          <MarkedHeading
            className="ig-h2"
            id={`${id}-heading`}
            mark={section.titleMark}
            title={section.title}
          />
        </div>
        <div className="ig-three">
          {section.items.map((item) => {
            const entry = item.statusOf ? integrationBySlug(item.statusOf) : undefined;
            return (
              <div key={item.title} className="ig-box">
                <Picto icon={item.icon} />
                <h3>{item.title}</h3>
                <p>{item.body}</p>
                {entry ? <EntryStatus entry={entry} words={words} /> : null}
                {item.link ? <More href={item.link.href}>{item.link.label}</More> : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
