/**
 * The top of `/resources` (board LandResources): `libraryHubTop`, the masthead (the page's h1,
 * search and kind filters) over the lead (the featured playbook large, two articles beside it),
 * and `libraryMore`, "More to read": every article and playbook the lead does not show. Every
 * card is a document of the library; the counts are read from it.
 */
import { ArrowRight } from "@gravity-ui/icons";
import Link from "@/src/components/land/kit/page-link";

import { localePath } from "@/src/functions/i18n/locale.function";
import {
  libraryPath,
  type LibraryHubTopSection,
  type LibraryMoreSection,
  type PostDoc,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { More, Section, Title } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { DocCard, DotLine } from "./cards";
import { Cover } from "./cover";
import { coverOf, kitOf, pagesLabel, playbookSteps, taskCount } from "./data";
import { HubControls, type HubSuggestion } from "./hub-controls";
import { loadCollection } from "./list";

export async function LibraryHubTop({ section, site, doc }: SectionProps<LibraryHubTopSection>) {
  const { locale } = site;
  const labels = site.settings.labels.library;
  const kit = kitOf("sections" in doc ? doc.sections : undefined);
  const [blog, guides, templates] = await Promise.all([
    loadCollection("blog", locale),
    loadCollection("guides", locale),
    loadCollection("templates", locale),
  ]);
  if (!kit) return null;
  const posts = [...blog, ...guides] as PostDoc[];
  const featured = posts.find((p) => p.slug === section.featured.slug);
  const side = section.side
    .map((s) => posts.find((p) => p.slug === s))
    .filter((p): p is PostDoc => Boolean(p));
  const w = kit.words;
  // What to offer when a search finds nothing: the first template and the first article.
  const suggestions: HubSuggestion[] = [];
  const tpl = templates[0];
  if (tpl) {
    const pages = kit.templates.find((x) => x.slug === tpl.slug)?.pages;
    suggestions.push({
      key: tpl._id,
      href: localePath(libraryPath(tpl), locale),
      title: tpl.title,
      meta: fill(section.suggestMeta, {
        kind: w.template,
        detail: pages
          ? pagesLabel(kit, pages)
          : tpl._type === "template"
            ? tpl.category
            : w.template,
      }),
    });
  }
  const art = side[0] ?? featured;
  if (art)
    suggestions.push({
      key: art._id,
      href: localePath(libraryPath(art), locale),
      title: art.title,
      meta: fill(section.suggestMeta, {
        kind: w.article,
        detail: fill(labels.readingTime, { minutes: art.readingMinutes }),
      }),
    });
  const steps = featured ? playbookSteps(featured, kit.playbook.stepN).steps : [];
  return (
    <section aria-labelledby="rs-h" className="rs-top">
      <div className="ld-wrap">
        <div className="rs-mast">
          <div>
            <h1 id="rs-h">{section.title}</h1>
            <p>{section.body}</p>
          </div>
          <HubControls
            suggestions={suggestions}
            counts={{
              articles: blog.length,
              playbooks: guides.length,
              templates: templates.length,
            }}
            words={{
              search: section.search,
              searchEmpty: section.searchEmpty,
              emptyTitle: section.emptyTitle,
              clear: section.clear,
              filters: section.filters,
              all: section.all,
              articles: w.articles,
              playbooks: w.playbooks,
              templates: w.templates,
            }}
          />
        </div>
        {/* The empty search draws here (hub-controls.tsx); the slot keeps no height until it does. */}
        <div aria-live="polite" className="rs-empty-slot" id="rs-empty-slot" />
        <div className="rs-lead" data-rs-sec="">
          {featured ? (
            <Link
              className="rs-card rs-feat"
              data-rs-item="playbooks"
              data-rs-text={`${featured.title} ${featured.summary}`.toLocaleLowerCase()}
              href={localePath(libraryPath(featured), locale)}
            >
              <Cover title cover={coverOf(kit, featured.slug)}>
                {steps.length ? (
                  <span className="rs-wstrip">
                    {steps.map((s) => (
                      <span key={s.id} className="rs-ws">
                        <i />
                        <small>{s.kicker}</small>
                      </span>
                    ))}
                  </span>
                ) : null}
              </Cover>
              <span className="rs-cb">
                <DotLine
                  items={[
                    <span key="pill" className="rs-pill">
                      {section.featured.pill}
                    </span>,
                    featured.author,
                    fill(w.tasks, { count: taskCount(featured) }),
                  ]}
                />
                <Title as="h2" className="text-balance" size="h2">
                  {featured.title}
                </Title>
                <p>{featured.summary}</p>
                <span className="rs-act">
                  <span className="rs-btn">
                    {section.featured.cta}
                    {/* rtl-mirrored: .rs-btn svg in library.css */}
                    <ArrowRight aria-hidden="true" />
                  </span>
                  <span className="rs-meta">{section.featured.note}</span>
                </span>
              </span>
            </Link>
          ) : null}
          <div className="rs-side">
            {side.map((p) => (
              <DocCard key={p._id} doc={p} kit={kit} labels={labels} locale={locale} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export async function LibraryMore({ section, site, doc }: SectionProps<LibraryMoreSection>) {
  const { locale } = site;
  const labels = site.settings.labels.library;
  const sections = "sections" in doc ? doc.sections : [];
  const kit = kitOf(sections);
  const top = sections.find((s): s is LibraryHubTopSection => s._type === "libraryHubTop");
  const shown = new Set([top?.featured.slug, ...(top?.side ?? [])]);
  const [blog, guides] = await Promise.all([
    loadCollection("blog", locale),
    loadCollection("guides", locale),
  ]);
  const rest = [...blog, ...guides].filter((d) => !shown.has(d.slug));
  if (!kit || !rest.length) return null;
  const firstGuide = rest.find((d) => d._type === "post" && d.kind === "guide");
  return (
    <Section
      head={false}
      section={section}
      tight
      className="pt-2!"
      // The hub's filters hide the section when none of its cards match.
    >
      <div data-rs-sec="">
        {/* `/resources/blog` and `/resources/guides` land here while each has fewer than six items. */}
        <span className="rs-anchor" id="blog" />
        <div className="rs-sh">
          <div>
            {section.eyebrow ? <p className="ld-eyebrow">{section.eyebrow}</p> : null}
            {section.title ? (
              <Title id={`${section.anchor ?? section._key}-heading`} mark={section.titleMark}>
                {section.title}
              </Title>
            ) : null}
          </div>
          {section.link ? (
            <More className="flex-none" href={section.link.href}>
              {section.link.label}
            </More>
          ) : null}
        </div>
        <div className="rs-more2">
          {rest.map((d) =>
            d === firstGuide ? (
              <div key={d._id} className="flex min-w-0 [&>a]:flex-1" id="playbooks">
                <span className="rs-anchor" id="guides" />
                <DocCard
                  horizontal
                  doc={d}
                  height={240}
                  kit={kit}
                  labels={labels}
                  locale={locale}
                />
              </div>
            ) : (
              <DocCard
                key={d._id}
                horizontal
                doc={d}
                height={240}
                kit={kit}
                labels={labels}
                locale={locale}
              />
            ),
          )}
        </div>
      </div>
    </Section>
  );
}
