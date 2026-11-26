/**
 * The changelog page (`/resources/changelog`, board LandResourcesChangelog):
 *
 * - `libraryChangelogTop`: the h1 and lede, each release by email or RSS, beside the latest release
 *   with its screen;
 * - `Releases` (drawn by `libraryList` for the changelog): the kind filters, then every release
 *   on the timeline: its date, version, kind and area, then its title, summary, points and
 *   screen (whole, on a pad that fits it).
 *
 * The entries live in Sanity (`changelogEntry`), so the console's What's new panel reads the same.
 */
import { ArrowRight, BroadcastSignal } from "@gravity-ui/icons";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type {
  ChangelogEntryDoc,
  LibraryChangelogTopSection,
  LibraryKitSection,
  SiteSettingsDoc,
} from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { ChangeChip, ReleaseVisual } from "./cards";
import { ChangelogFilters } from "./changelog-filters";
import { loadKit } from "./data";
import { formatDate } from "./format";
import { loadCollection } from "./collection";
import { RichText } from "./rich-text";
import { SubscribeForm } from "./subscribe-form";

type Labels = SiteSettingsDoc["labels"]["library"];

export async function LibraryChangelogTop({
  section,
  site,
}: SectionProps<LibraryChangelogTopSection>) {
  const { locale } = site;
  const labels = site.settings.labels.library;
  const [kit, docs] = await Promise.all([loadKit(locale), loadCollection("changelog", locale)]);
  const latest = docs[0] as ChangelogEntryDoc | undefined;
  return (
    <section aria-labelledby="rs-ch" className="rs-chead">
      <div className="ld-wrap rs-chead-g">
        <div className="flex flex-col items-start gap-5">
          {kit ? (
            <nav aria-label={kit.words.breadcrumb} className="rs-crumb">
              {/* states: .rs-crumb a, library.css */}
              <a href={localePath("/resources", locale)}>{kit.words.resources}</a>
              {/* rtl-mirrored: .rs-crumb svg in library.css */}
              <ArrowRight aria-hidden="true" />
              <span aria-current="page">{kit.words.whatsNew}</span>
            </nav>
          ) : null}
          <h1 id="rs-ch">{section.title}</h1>
          <p className="ld-lead text-muted">{section.body}</p>
          <SubscribeForm
            showLabel
            className="max-w-[480px]"
            list="releases"
            server={site.settings.forms.common.server}
            words={section.subscribe}
          />
          <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {kit ? (
              <a
                className="ld-more"
                href={localePath(kit.changelog.rss.href, locale)}
                type="application/rss+xml"
              >
                <BroadcastSignal aria-hidden="true" />
                {kit.changelog.rss.label}
              </a>
            ) : null}
            <span className="ld-fine text-muted">{section.subscribe.fine}</span>
          </span>
        </div>
        {latest && kit ? (
          <article aria-labelledby="rs-lt" className="rs-latest">
            <div className="rs-latest-h">
              <span className="flex flex-wrap items-center gap-2">
                <span className="rs-ver">{kit.changelog.latest}</span>
                <ChangeChip entry={latest} labels={labels} />
                <span className="rs-meta">
                  <time dateTime={latest.date}>{formatDate(latest.date, locale)}</time>
                  <i aria-hidden="true" className="rs-dot" />
                  {latest.version}
                </span>
              </span>
              <h2 id="rs-lt">{latest.title}</h2>
              <p>{latest.summary}</p>
              <a className="ld-more self-start" href={`#${latest.slug}`}>
                {kit.changelog.read}
                {/* rtl-mirrored: .rs-btn svg in library.css */}
                <ArrowRight aria-hidden="true" />
              </a>
            </div>
            <ReleaseVisual entry={latest} kit={kit} />
          </article>
        ) : null}
      </div>
    </section>
  );
}

/** The changelog's timeline with its kind filters (the `libraryList` of the changelog). */
export function Releases({
  docs,
  kit,
  labels,
  locale,
}: {
  docs: ChangelogEntryDoc[];
  kit: LibraryKitSection;
  labels: Labels;
  locale: Locale;
}) {
  const counts = { new: 0, improved: 0, fixed: 0 };
  for (const d of docs) counts[d.type] += 1;
  return (
    <div className="flex flex-col gap-2">
      <div className="rs-cfilter">
        <ChangelogFilters
          counts={counts}
          words={{
            all: kit.changelog.all,
            filters: kit.changelog.filters,
            kinds: labels.changeTypes,
          }}
        />
      </div>
      <ol className="flex flex-col">
        {docs.map((d) => {
          const extra = kit.releases.find((r) => r.slug === d.slug);
          return (
            <li key={d._id} className="rs-ent" data-rs-change={d.type} id={d.slug}>
              {/* The date column carries the release's kind and area too, so it is not an empty
                  strip beside a long entry (ACA-2346). */}
              <div className="rs-ent-d">
                <b>
                  <time dateTime={d.date}>{formatDate(d.date, locale)}</time>
                </b>
                <small>{d.version}</small>
                <span className="rs-ent-k">
                  <ChangeChip entry={d} labels={labels} />
                  {extra?.area ? <span className="rs-pill n">{extra.area}</span> : null}
                </span>
              </div>
              <div aria-hidden="true" className="rs-ent-n">
                <i />
              </div>
              <article aria-labelledby={`${d.slug}-title`} className="rs-ent-b">
                <div className="rs-ent-t">
                  <h3 id={`${d.slug}-title`}>
                    {/* states: .rs-ent-t h3 a, library.css */}
                    <a href={`#${d.slug}`}>{d.title}</a>
                  </h3>
                  <p>{d.summary}</p>
                  <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={d.body} />
                </div>
                <ReleaseVisual entry={d} kit={kit} />
              </article>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
