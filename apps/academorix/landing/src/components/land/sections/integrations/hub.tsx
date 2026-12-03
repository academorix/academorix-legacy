/**
 * The integrations hub, `/integrations` (ACA-2609; boards AppsStoreHub, AppsStoreHubDark and
 * AppsStoreHubPhone P1-P2; apps/academorix/docs/src/internal/standards/ui.md "The integrations hub"):
 *
 *   `integrationsHub`      the hero: eyebrow with the count, the page's h1, the lede, Book a demo and
 *                          Open the Apps store (How Apps works where the store does not serve), the
 *                          legend; beside it the drift-and-connect drawing of every connection around
 *                          the 3D A (decorative: the directory is its text) and its Pause button;
 *   `integrationsApps`     "Every connection, by what it does": one card per connection with its
 *                          category, status and the app it lives in, linking the connection's own
 *                          page `/integrations/<slug>` (so does its tile in the drawing); each
 *                          category's first card is that category's anchor (`#payments`, ACA-3038);
 *   `integrationsReach`    "A tool we do not list?": Zapier and webhooks, the developer API and
 *                          writing to us, each only where it is true (`hubReachItems`);
 *   `integrationsRequest`  the store's lime request slab, in the store's own words, whose action opens
 *                          the store's request dialog; left out where the store does not serve.
 *
 * Every fact comes from the catalogue when the page renders (`src/functions/apps-store/hub.function.ts`): the connections
 * in the directory's order, each one's status from the one status source for the environment the page
 * is served in (`storeEnv`; the connection and its app, the Ops record first, then the pilot
 * switches, so an app its switch holds back is Coming), its mark (`provider-marks.ts` only), its place
 * on the board and the counts. Nothing here installs or prices anything. Every word is content.
 */
import { DEFAULT_LOCALE, localePath, type Locale } from "@/src/functions/i18n/locale.function";
import {
  getPage,
  type AnyDoc,
  type AppsStoreHomeSection,
  type IntegrationsAppsSection,
  type IntegrationsHubSection,
  type IntegrationsReachSection,
  type IntegrationsRequestSection,
  type IntegrationsWordsSection,
} from "@/src/constants/marketing/content";
import { storeEnv } from "@/src/constants/marketing/content/apps-store.constant";
import { fill } from "@/src/constants/marketing/copy.constant";
import { storePageApps } from "@/src/functions/apps-store/catalogue.function";
import {
  hubCardIds,
  hubCategoryAnchors,
  hubConnections,
  hubCounts,
  hubDetailHref,
  hubDrift,
  hubLines,
  hubPlace,
  hubReachItems,
  hubStatus,
  hubStoreLinks,
  inDrawOrder,
  HUB_FIELD,
  type HubConnection,
  type HubSource,
} from "@/src/functions/apps-store/hub.function";
import { getStatusMap } from "@/src/functions/website/status.function";
import Image from "next/image";
import type { CSSProperties } from "react";

import Link from "@/src/components/land/kit/page-link";

import { Eyebrow, More, Picto, Section, Status, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { PartnerTile } from "../../kit/partner-tile";
import type { SectionProps } from "../types";
import { categoryName, wordsOf } from "./parts";
import { HubStage } from "./hub-stage";

/** A style with the drawing's custom properties (a tile's place and tilt, a dot's run). */
type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** The build's store, read once per render. */
const storeBuild = () => ({
  appEnv: process.env.NEXT_PUBLIC_APP_ENV,
  storeUrl: process.env.NEXT_PUBLIC_APPS_STORE_URL,
});

/**
 * What the hub reads its statuses from when the page renders: the Ops status record, the store
 * catalogue built with it, and the environment the page is served in, read as the store reads it.
 */
export async function hubSourceNow(): Promise<HubSource> {
  const record = await getStatusMap();
  const env = storeEnv({
    ACADEMORIX_APP_ENV: process.env.ACADEMORIX_APP_ENV,
    NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  });
  return { entries: storePageApps(record), env, record };
}

/** The page's connections, from the catalogue where the page is served. */
async function connectionsNow(): Promise<HubConnection[]> {
  return hubConnections(await hubSourceNow());
}

/** A connection's status chip: the icon and the word, never colour alone. */
function StatusChip({
  status,
  words,
  small,
}: {
  status: HubConnection["status"];
  words: IntegrationsWordsSection | null;
  small?: boolean;
}) {
  return (
    <Status className={small ? "ih-st-sm" : undefined} kind={status === "live" ? "ok" : "coming"}>
      {status === "live" ? words?.live : words?.coming}
    </Status>
  );
}

/** The drift-and-connect drawing: the lines and dots, the 3D A, every tile at its place. */
function HubDrawing({
  connections,
  words,
  locale,
}: {
  connections: readonly HubConnection[];
  words: IntegrationsWordsSection | null;
  locale: Locale;
}) {
  // clockwise from the top, as the board places them (the phone grid reads the same order)
  const drawn = inDrawOrder(connections);
  const lines = hubLines(drawn);
  return (
    <>
      <svg
        className="ih-lines"
        focusable="false"
        viewBox={`0 0 ${HUB_FIELD.width} ${HUB_FIELD.height}`}
      >
        {lines.map((l) => (
          <path
            key={l.slug}
            className={l.status === "live" ? "ih-ln" : "ih-ln is-coming"}
            d={l.d}
          />
        ))}
        {lines.map((l, i) => {
          if (!l.dot) return null;
          // each dot keeps its own pace, so the lines never pulse as one
          const run: Vars = {
            "--dx": `${l.dot.dx}px`,
            "--dy": `${l.dot.dy}px`,
            "--dts": `${(4 + (i % 5) * 0.4).toFixed(1)}s`,
          };
          return (
            <circle
              key={`${l.slug}-dot`}
              className="ih-dot"
              cx={l.dot.cx}
              cy={l.dot.cy}
              r="5"
              style={run}
            />
          );
        })}
      </svg>
      <span className="ih-core">
        <Image
          alt=""
          className="ih-core-img ih-core-light"
          height={1080}
          sizes="176px"
          src="/brand/apps-store/apps-3d-a-square-light.png"
          width={1080}
        />
        <Image
          alt=""
          className="ih-core-img ih-core-dark"
          height={1080}
          sizes="176px"
          src="/brand/apps-store/apps-3d-a-square-dark.png"
          width={1080}
        />
      </span>
      <ul className="ih-tiles">
        {drawn.map((c, i) => {
          const place = hubPlace(c.slot);
          const drift = hubDrift(i);
          const at: Vars = {
            "--x": place.x,
            "--y": place.y,
            "--tilt": place.tilt,
            "--ddx": `${drift.dx}px`,
            "--ddy": `${drift.dy}px`,
            "--dds": `${drift.seconds}s`,
          };
          return (
            <li key={c.slug} className={`ih-tile is-${c.status}`} style={at}>
              {/* the drawing is aria-hidden: a pointer opens the connection's page from its tile, a
                  keyboard and a screen reader from its card in the directory (out of the tab order) */}
              <Link
                className="ih-tile-a"
                href={localePath(hubDetailHref(c.slug), locale)}
                tabIndex={-1}
              >
                <span className="ih-drift">
                  <PartnerTile art={c.tile} name={c.name} wide={c.wide} />
                </span>
                <b>{c.name}</b>
              </Link>
              {c.status === "coming" ? <StatusChip small status={c.status} words={words} /> : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** `integrationsHub` — the words beside the drift-and-connect drawing. */
export async function IntegrationsHub({
  section,
  doc,
  locale,
}: {
  section: IntegrationsHubSection;
  doc: AnyDoc;
  locale: Locale;
}) {
  const words = wordsOf(doc);
  const connections = await connectionsNow();
  const counts = hubCounts(connections);
  const store = hubStoreLinks(locale, DEFAULT_LOCALE, storeBuild());
  const anchor = section.anchor ?? section._key;
  return (
    <Section
      bare
      ownHead
      head={false}
      id={anchor}
      kind="ih-sec"
      section={{ _key: section._key, anchor, title: section.title }}
    >
      <div className="ih-hero">
        <div className="ih-words">
          <Eyebrow>
            {section.eyebrow ? `${section.eyebrow} · ` : null}
            {fill(section.summary, { count: counts.all })}
          </Eyebrow>
          <Title as="h1" id={`${anchor}-heading`} mark={section.titleMark} size="hero">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          <Actions>
            <Cta href={section.demo.href} size="lg" track="cta.integrations.demo" variant="primary">
              {section.demo.label}
            </Cta>
            {store.home ? (
              <Cta
                href={store.home}
                size="lg"
                track="cta.integrations.store"
                variant="secondary"
                volt={false}
              >
                {section.store}
              </Cta>
            ) : (
              <Cta
                href={section.storeClosed.href}
                size="lg"
                track="cta.integrations.apps"
                variant="secondary"
                volt={false}
              >
                {section.storeClosed.label}
              </Cta>
            )}
          </Actions>
          <p className="ih-legend">
            <span>
              <i aria-hidden="true" className="ih-key" />
              {fill(section.liveKey, { count: counts.live })}
            </span>
            <span>
              <i aria-hidden="true" className="ih-key is-coming" />
              {fill(section.comingKey, { count: counts.coming })}
            </span>
            <span>{section.worksWith}</span>
          </p>
        </div>
        <HubStage labels={{ pause: section.pause, play: section.play }}>
          <HubDrawing connections={connections} locale={locale} words={words} />
        </HubStage>
      </div>
    </Section>
  );
}

/** `integrationsApps` — every connection, by what it does, with the app it lives in. */
export async function IntegrationsApps({
  section,
  doc,
  locale,
}: {
  section: IntegrationsAppsSection;
  doc: AnyDoc;
  locale: Locale;
}) {
  const words = wordsOf(doc);
  const connections = await connectionsNow();
  const store = hubStoreLinks(locale, DEFAULT_LOCALE, storeBuild());
  const appName = (key: string) => section.apps.find((a) => a.key === key)?.name ?? "";
  const anchor = section.anchor ?? section._key;
  // each category's first card is its anchor: a connection's page links "All <category> apps" there
  const categoryAt = hubCategoryAnchors(connections);
  const link = store.home
    ? { href: store.home, label: section.store }
    : { href: section.storeClosed.href, label: section.storeClosed.label };
  return (
    <Section
      headAside={
        <More className="ih-dir-more" href={link.href} track="cta.integrations.directory.store">
          {link.label}
        </More>
      }
      id={anchor}
      section={{ ...section, anchor }}
      tight
    >
      <ul className="ih-dir">
        {connections.map((c) => {
          const ids = hubCardIds(anchor, c.slug);
          return (
            <li key={c.slug} id={categoryAt.get(c.slug)}>
              {/* the name says the provider and its status; the description, all else the card shows */}
              <Link
                aria-describedby={`${ids.category} ${ids.app}`}
                aria-label={fill(words?.cardLabel ?? "{name}", {
                  name: c.name,
                  status: (c.status === "live" ? words?.live : words?.coming) ?? "",
                })}
                className="ih-cell"
                href={localePath(hubDetailHref(c.slug), locale)}
              >
                <span className="ih-cell-h">
                  <PartnerTile art={c.tile} name={c.name} size="sm" />
                  <span className="ih-cell-n">
                    <b>{c.name}</b>
                    <small id={ids.category}>{categoryName(words, c.category)}</small>
                  </span>
                  <StatusChip small status={c.status} words={words} />
                </span>
                <p id={ids.app}>{fill(section.inApp, { app: appName(c.app.key) })}</p>
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/**
 * `integrationsReach` — when a tool is not listed: Zapier and webhooks, the developer API, or write to
 * us; each box only where it is true where the page is served (`hubReachItems`: a connection's box
 * while that connection reads Live, the writing box where the store's request slab is not served).
 * With none true, the section is left out.
 */
export async function IntegrationsReach({
  section,
  doc,
  locale,
}: {
  section: IntegrationsReachSection;
  doc: AnyDoc;
  locale: Locale;
}) {
  const words = wordsOf(doc);
  const source = await hubSourceNow();
  const store = hubStoreLinks(locale, DEFAULT_LOCALE, storeBuild());
  const items = hubReachItems(section.items, source, store.request);
  if (items.length === 0) return null;
  const anchor = section.anchor ?? section._key;
  return (
    <Section id={anchor} section={{ ...section, anchor }} tight>
      <ul className="ig-three">
        {items.map((item) => {
          const status = item.statusOf ? hubStatus(item.statusOf, source) : null;
          return (
            <li key={item.title} className="ig-box">
              <Picto icon={item.icon} />
              <h3>{item.title}</h3>
              <p>{item.body}</p>
              {status ? <StatusChip small status={status} words={words} /> : null}
              {item.link ? (
                <More href={item.link.href} track="cta.integrations.reach">
                  {item.link.label}
                </More>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

const isStoreHome = (s: { _type: string }): s is AppsStoreHomeSection =>
  s._type === "appsStoreHome";

/** `integrationsRequest` — the store's lime request slab, in the store's words. */
export async function IntegrationsRequest({
  section,
  locale,
}: {
  section: IntegrationsRequestSection;
  locale: Locale;
}) {
  const store = hubStoreLinks(locale, DEFAULT_LOCALE, storeBuild());
  if (!store.request) return null;
  const storeDoc = await getPage("page", "apps-store", locale);
  const request = storeDoc?.sections.find(isStoreHome)?.request;
  if (!request) return null;
  const anchor = section.anchor ?? section._key;
  return (
    <Section
      head={false}
      id={anchor}
      kind="lk-cta"
      label={request.title}
      section={{ _key: section._key, anchor }}
    >
      <div className="as-request">
        <div className="flex flex-col gap-4">
          <Eyebrow>{request.eyebrow}</Eyebrow>
          <Title as="h2" size="display">
            {request.title}
          </Title>
          <p className="ld-lead">{request.body}</p>
        </div>
        <div className="as-request-act">
          <Cta
            block
            href={store.request}
            size="lg"
            track="cta.integrations.request"
            variant="primary"
          >
            {request.action.label}
          </Cta>
          <p className="as-request-fine">{request.fine}</p>
        </div>
      </div>
    </Section>
  );
}

/* The registry's renderers: each hands the page's language to its async section. */

export function IntegrationsHubBlock({ section, doc, site }: SectionProps<IntegrationsHubSection>) {
  return <IntegrationsHub doc={doc} locale={site.locale} section={section} />;
}

export function IntegrationsAppsBlock({
  section,
  doc,
  site,
}: SectionProps<IntegrationsAppsSection>) {
  return <IntegrationsApps doc={doc} locale={site.locale} section={section} />;
}

export function IntegrationsReachBlock({
  section,
  doc,
  site,
}: SectionProps<IntegrationsReachSection>) {
  return <IntegrationsReach doc={doc} locale={site.locale} section={section} />;
}

export function IntegrationsRequestBlock({
  section,
  site,
}: SectionProps<IntegrationsRequestSection>) {
  return <IntegrationsRequest locale={site.locale} section={section} />;
}
