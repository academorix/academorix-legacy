/**
 * A playbook (`/resources/guides/<slug>`, board LandPlaybook): an interactive guide, not plain
 * text. The guide's own headings are its steps and their list items the tasks to tick; each step
 * offers the template it needs (the kit's, or the first one its tasks link to) or a Help Centre
 * article, and shows the screen that does it in Academorix ("Do this in Academorix", from the
 * kit). Then the related cards, the academy letter and the closing band. Print gives the PDF.
 */
import { ArrowDownToLine } from "@gravity-ui/icons";
import Link from "@/src/components/land/kit/page-link";

import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import {
  libraryPath,
  type CtaSection,
  type LibraryDoc,
  type LibraryKitSection,
  type LibraryPlaybookStep,
  type PageDoc,
  type PostDoc,
  type SiteSettingsDoc,
  type TemplateDoc,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { PhoneCrop } from "#components/land/kit/frames";
import { Picto } from "#components/land/kit/base";
import { ExternalMark, SiteLink } from "#components/land/kit/link";
import { Shot } from "#components/land/kit/shot";
import { Picture } from "./cover";
import { helpHref, pagesLabel, playbookSteps } from "./data";
import { Band, Crumb, Letter, Related, siteOf } from "./entry-parts";
import { formatDate } from "./format";
import { Playbook, type PlaybookStepView } from "./playbook-client";
import { RichInline, RichText } from "./rich-text";

/** The screen of a step: a browser screen cut by the card, or the zoomed phone with its lift. */
function StepSide({ extra, doThis }: { extra: LibraryPlaybookStep; doThis: string }) {
  const shot = extra.shot;
  if (!shot) return null;
  const phone = shot.frame === "phone" || shot.frame === "android";
  return (
    <>
      <span className="rs-do">{doThis}</span>
      {phone ? (
        <div className="rs-phone">
          <PhoneCrop
            lift={extra.lift ? <Picture shot={extra.lift} sizes="300px" /> : undefined}
            show={typeof shot.crop === "number" ? shot.crop : 0.62}
          >
            <Picture shot={shot} sizes="340px" />
          </PhoneCrop>
        </div>
      ) : (
        <Shot caption={false} flush={["r", "b"]} shot={shot} sizes="760px" />
      )}
    </>
  );
}

/** The card at the foot of a step: its template, or its Help Centre article. */
function Offer({
  template,
  help,
  kit,
  locale,
  newTab,
}: {
  template?: TemplateDoc;
  help?: LibraryPlaybookStep["help"];
  kit: LibraryKitSection;
  locale: Locale;
  newTab: string;
}) {
  const p = kit.playbook;
  if (template) {
    const cover = kit.covers.find((c) => c.slug === template.slug);
    const extra = kit.templates.find((t) => t.slug === template.slug);
    const pages = extra?.pages;
    const thumb = extra?.thumb ?? cover?.shot;
    return (
      <Link className="rs-offer" href={localePath(libraryPath(template), locale)}>
        <span aria-hidden="true" className="rs-offer-art">
          {thumb ? <Picture shot={thumb} sizes="64px" /> : null}
        </span>
        <span className="min-w-0">
          <small className="mt-0! mb-0.5!">{p.templateForStep}</small>
          <b>{template.title}</b>
          <small>
            {[pages ? pagesLabel(kit, pages) : null, kit.words.formats.join(", ")]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </span>
        <span className="rs-get">
          <ArrowDownToLine aria-hidden="true" />
          {p.getIt}
        </span>
      </Link>
    );
  }
  if (help) {
    return (
      <SiteLink
        className="rs-offer"
        href={helpHref(locale, help.path)}
        mark={false}
        newTabLabel={newTab}
      >
        <Picto icon="book" />
        <span className="min-w-0">
          <b>{help.label}</b>
          <small>help.academorix.com</small>
        </span>
        <ExternalMark />
      </SiteLink>
    );
  }
  return null;
}

export function PlaybookPage({
  doc,
  kit,
  hub,
  index,
  settings,
  locale,
  fallbackBand,
}: {
  doc: PostDoc;
  kit: LibraryKitSection;
  hub: PageDoc | null;
  index: Map<string, LibraryDoc>;
  settings: SiteSettingsDoc;
  locale: Locale;
  fallbackBand: CtaSection | undefined;
}) {
  const labels = settings.labels.library;
  const p = kit.playbook;
  const extra = kit.playbooks.find((x) => x.slug === doc.slug);
  const cover = kit.covers.find((c) => c.slug === doc.slug);
  const { intro, steps, outro } = playbookSteps(doc, p.stepN);
  const templateOf = (slug?: string) =>
    slug ? (index.get(slug) as TemplateDoc | undefined) : undefined;
  const offered: TemplateDoc[] = [];

  const views: PlaybookStepView[] = steps.map((s, i) => {
    const ex = extra?.steps?.[i] ?? { _key: s.id };
    const template = templateOf(ex.template ?? s.templates[0]);
    if (template && !offered.includes(template)) offered.push(template);
    return {
      id: s.id,
      kicker: s.kicker,
      title: s.title,
      body: s.body.length ? (
        <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={s.body} />
      ) : null,
      tasks: s.tasks.map((t) => ({
        key: t._key,
        label: t.children.map((c) => c.text).join(""),
        node: <RichInline locale={locale} newTabLabel={labels.opensInNewTab} value={[t]} />,
      })),
      offer: (
        <Offer
          help={template ? undefined : ex.help}
          kit={kit}
          locale={locale}
          newTab={labels.opensInNewTab}
          template={template}
        />
      ),
      side: ex.shot ? <StepSide doThis={p.doThis} extra={ex} /> : null,
      tall: ex.shot?.frame === "phone",
    };
  });
  const tasks = views.reduce((n, v) => n + v.tasks.length, 0);

  const head = (
    <>
      <Crumb
        current={cover?.category ?? doc.title}
        kind={{ label: kit.words.playbooks, type: "playbooks" }}
        kit={kit}
        locale={locale}
      />
      {cover?.label ? <span className="rs-pill">{cover.label}</span> : null}
      <h1 id="entry-title">{doc.title}</h1>
      <p className="ld-lead text-muted">{doc.summary}</p>
      {intro.length ? (
        <div className="max-w-[60ch] text-muted">
          <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={intro} />
        </div>
      ) : null}
    </>
  );
  const facts = (
    <dl className="rs-facts">
      {extra?.time ? (
        <div>
          <dt>{p.facts.time}</dt>
          <dd>{extra.time}</dd>
        </div>
      ) : null}
      <div>
        <dt>{p.facts.tasks}</dt>
        <dd>{fill(p.facts.tasksValue, { tasks, steps: views.length })}</dd>
      </div>
      {offered.length ? (
        <div>
          <dt>{p.facts.templates}</dt>
          <dd>{offered.map((t) => t.title).join(", ")}</dd>
        </div>
      ) : null}
      <div>
        <dt>{p.facts.by}</dt>
        <dd>{doc.author}</dd>
      </div>
      <div className="wide">
        <dt>{p.facts.updated}</dt>
        <dd>
          <time dateTime={doc.publishedAt}>{formatDate(doc.publishedAt, locale)}</time>
        </dd>
      </div>
    </dl>
  );

  const others = [...index.values()].filter(
    (d) => d.slug !== doc.slug && (d._type === "post" || d._type === "template"),
  );
  const related = extra?.related ?? {
    title: fill(labels.moreIn, { hub: kit.words.resources }),
    items: others.slice(0, 4).map((d) => d.slug),
  };
  const site = siteOf(locale, settings);
  const hubBand = hub?.sections.find((s): s is CtaSection => s._type === "cta");

  return (
    <>
      <article aria-labelledby="entry-title">
        <Playbook
          facts={facts}
          head={head}
          slug={doc.slug}
          steps={views}
          words={{
            progress: p.progress,
            stepsDone: p.stepsDone,
            tasksDone: p.tasksDone,
            saved: p.saved,
            reset: p.reset,
            start: p.start,
            continue: p.continue,
            print: p.print,
            printPlaybook: p.printPlaybook,
            done: p.done,
            inProgress: p.inProgress,
            todo: p.todo,
            ticksNote: p.ticksNote,
            stepTasks: p.stepTasks,
            stepsLabel: p.stepsLabel,
          }}
        />
        {outro.length ? (
          <div className="ld-sec tight pt-0!">
            <div className="ld-wrap max-w-[68ch]">
              <RichText locale={locale} newTabLabel={labels.opensInNewTab} value={outro} />
            </div>
          </div>
        ) : null}
      </article>
      <Related
        columns={4}
        index={index}
        kit={kit}
        labels={labels}
        locale={locale}
        related={related}
      />
      <Letter hub={hub} site={site} />
      <Band band={extra?.band} doc={hub} fallback={hubBand ?? fallbackBand} site={site} />
    </>
  );
}
