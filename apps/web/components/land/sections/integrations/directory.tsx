/**
 * The directory page `/integrations` (board LandIntegrations, canvas v21-3): the hero with every
 * provider in a mosaic, the filterable directory, the controls every connection shares and what
 * to do when a tool is not listed. Providers, categories and statuses come from the catalogue
 * (./catalogue.ts); the words from the page document.
 */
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
import { INTEGRATION_DIRECTORY, countByStatus, integrationBySlug } from "./catalogue";
import { DirectoryFilter } from "./directory-filter";
import {
  EntryStatus,
  MarkedHeading,
  SlashLabel,
  categoryName,
  fill,
  variantFor,
  wordsOf,
} from "./parts";
import { ProviderTile } from "./provider-mark";

/** `integrationsHero` — words beside the mosaic of every provider, then three points. */
export function IntegrationsHero({ section, doc }: SectionProps<IntegrationsHeroSection>) {
  const words = wordsOf(doc);
  const id = section.anchor ?? section._key;
  const actions = [section.primary, section.secondary].filter((a): a is NonNullable<typeof a> =>
    Boolean(a),
  );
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
              {actions.map((a) => (
                <Cta key={a.href + a.label} href={a.href} size="lg" variant={variantFor(a.href)}>
                  {a.label}
                </Cta>
              ))}
            </Actions>
          </div>
          <div className="ig-scene">
            <ul aria-label={section.mosaicLabel} className="ig-mos">
              {INTEGRATION_DIRECTORY.map((e) => (
                <li key={e.slug} className={`ig-mt ${e.status}`}>
                  <ProviderTile entry={e} size="lg" />
                  <span className="min-w-0 max-w-full">
                    <b>{e.name}</b>
                    <small>{categoryName(words, e.category)}</small>
                  </span>
                  {e.status === "coming" ? (
                    <EntryStatus className="ig-mt-st" entry={e} words={words} />
                  ) : (
                    <span className="sr-only">{words?.live}</span>
                  )}
                </li>
              ))}
            </ul>
            <p className="ig-key">
              <span>
                <i aria-hidden="true" />
                {fill(section.liveKey, { count: countByStatus("live") })}
              </span>
              <span>{fill(section.comingKey, { count: countByStatus("coming") })}</span>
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
