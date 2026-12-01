/**
 * `libraryShelf` — one type of the resource library on the `/resources` hub (PAGE-TYPES section 6,
 * "no thin pages"; board LandResources). Below `OWN_INDEX_MIN_ITEMS` published items the type has
 * no index page of its own: the shelf lists every item, and `/resources/<hub>` redirects to this
 * shelf (`/resources#<hub>`: the section's anchor, or a hidden anchor of that name). From that many
 * on, the shelf shows the newest few and a quiet link to the type's own index. Templates draw as
 * their first page with the formats, releases with their screen, articles and playbooks with their
 * cover. Draws nothing while the type is empty: no "nothing here yet" shelf.
 */
import { localePath } from "@/src/functions/i18n/locale.function";
import {
  libraryPath,
  type ChangelogEntryDoc,
  type LibraryShelfSection,
  type TemplateDoc,
} from "@/src/constants/marketing/content";
import {
  COLLECTIONS,
  hubHref,
  hubMode,
} from "@/src/constants/marketing/content/collections.constant";

import { More, Section, Title } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { DocCard, ReleaseCard, TemplateCard } from "./cards";
import { kitOf } from "./data";
import { loadCollection } from "./list";
import { EntryGrid } from "./parts";

export async function LibraryShelf({ section, site, doc }: SectionProps<LibraryShelfSection>) {
  const { locale } = site;
  const labels = site.settings.labels.library;
  const docs = await loadCollection(section.collection, locale);
  if (!docs.length) return null;
  const kit = kitOf("sections" in doc ? doc.sections : undefined);
  const mode = hubMode(section.collection, docs.length);
  const shown = mode === "index" ? docs.slice(0, section.limit ?? 3) : docs;
  const hub = COLLECTIONS[section.collection].hub;
  const anchor = section.anchor ?? hub;
  const links = [
    ...(section.links ?? []),
    ...(mode === "index" && section.allLabel
      ? [{ label: section.allLabel, href: hubHref(section.collection, docs.length) }]
      : []),
  ];
  const headingId = `${anchor}-heading`;
  return (
    <Section head={false} section={{ ...section, anchor }}>
      <div data-rs-sec="">
        {/* The address a type below six items redirects to, when the section's anchor differs. */}
        {anchor !== hub ? <span className="rs-anchor" id={hub} /> : null}
        <div className="rs-sh">
          <div>
            {section.eyebrow ? <p className="ld-eyebrow">{section.eyebrow}</p> : null}
            {section.title ? (
              <Title id={headingId} mark={section.titleMark}>
                {section.title}
              </Title>
            ) : null}
            {section.lede ? <p className="ld-body">{section.lede}</p> : null}
          </div>
          {links.length ? (
            <span className="rs-links">
              {links.map((l) => (
                <More key={l.href} href={localePath(l.href, locale)}>
                  {l.label}
                </More>
              ))}
            </span>
          ) : null}
        </div>
        {!kit ? (
          <EntryGrid docs={shown} labels={labels} locale={locale} />
        ) : section.collection === "templates" ? (
          <div className="rs-shelf">
            {(shown as TemplateDoc[]).map((d) => (
              <TemplateCard key={d._id} doc={d} kit={kit} locale={locale} />
            ))}
          </div>
        ) : section.collection === "changelog" ? (
          <div className="rs-rels">
            {(shown as ChangelogEntryDoc[]).map((d) => (
              <ReleaseCard
                key={d._id}
                entry={d}
                href={localePath(libraryPath(d), locale)}
                kit={kit}
                labels={labels}
                locale={locale}
              />
            ))}
          </div>
        ) : (
          <div className="rs-more2">
            {shown.map((d) => (
              <DocCard key={d._id} horizontal doc={d} kit={kit} labels={labels} locale={locale} />
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}
