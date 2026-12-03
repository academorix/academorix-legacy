/**
 * The page basics in the 2026-11 design: hero, facts, feature and link grids, questions, the
 * closing band, prose, tables, comparison, quotes and the anchor chips. One component per Sanity
 * section type of `content/schema/core.ts`; all server components.
 */
import { CircleCheck, CircleMinus, CircleXmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  AnchorNavSection,
  AudienceGridSection,
  ComparisonCell,
  ComparisonSection,
  CtaSection,
  FactsSection,
  FaqSection,
  FeatureGridSection,
  HeroSection,
  LinkGridSection,
  ProductShot,
  ProseSection,
  StatsSection,
  TableSection,
  TestimonialsSection,
} from "@/src/constants/marketing/content";
import { faqLd } from "@/src/functions/marketing/ld.function";
import { publishableTestimonials } from "@/src/functions/marketing/testimonial-consent.function";

import { SportPattern } from "../brand/sport-pattern";
import { Bars, Checks, Eyebrow, More, MoreLabel, Picto, Section, Status, Title } from "../kit/base";
import { Actions, Cta } from "../kit/cta";
import { Faq } from "../kit/faq";
import { Photo } from "../kit/photo";
import { Shot } from "../kit/shot";
import { JsonLd } from "../util/json-ld";
import { SmartLink } from "../util/smart-link";
import type { SectionProps } from "./types";
import { AccountDeletionRequest } from "./trust/deletion-request";

const COLS: Record<2 | 3 | 4, string> = { 2: "c2", 3: "", 4: "c4" };

/** The app screenshots that stand in for the earlier coded phone mockups (`hero.visual`). */
const PHONE_SHOT: Record<"phoneCoach" | "phoneFamily" | "phoneAthlete", string> = {
  phoneCoach: "/product/app-coach-today.webp",
  phoneFamily: "/product/app-family-home.webp",
  phoneAthlete: "/product/app-athlete-card.webp",
};

/**
 * `hero` — the top of a page that is not the home page: eyebrow, the page title (its marked word
 * on the lime slab), a lead, actions, and a picture on the far side over a slanted soft slab
 * (a product shot, a library photo, or the page's pictogram).
 */
export function Hero({ section, site }: SectionProps<HeroSection>) {
  const id = section.anchor ?? section._key;
  const visual = section.visual ?? (section.pictogram ? "pictogram" : "none");
  const phone =
    visual === "phoneCoach" || visual === "phoneFamily" || visual === "phoneAthlete"
      ? visual
      : null;
  const shot: ProductShot | undefined =
    section.shot ??
    (phone
      ? {
          frame: "phone",
          src: PHONE_SHOT[phone],
          width: 480,
          height: 597,
          alt: site.settings.labels.common.appScreen,
        }
      : undefined);
  const hasPicture = Boolean(
    shot || section.photo || (visual === "pictogram" && section.pictogram),
  );
  const dark = section.tone === "night";
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-hero", dark && "dark ld-band")}
      id={id}
    >
      {/* No slanted lime panel in a hero (owner, 15 Nov). */}
      {section.pattern ? (
        <SportPattern
          className="pointer-events-none absolute inset-0 size-full text-foreground/[0.05]"
          kind={section.pattern}
        />
      ) : null}
      <div
        className={cn(
          "ld-wrap grid items-center gap-(--ld-col-gap)",
          hasPicture && "min-[900px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]",
        )}
      >
        <div className="flex min-w-0 flex-col items-start gap-6">
          <div className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {section.badge ? <Status kind="new">{section.badge}</Status> : null}
          </div>
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.ctas?.length ? (
            <Actions>
              {section.ctas.map((c, i) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={
                    c.variant === "tertiary"
                      ? "ghost"
                      : (c.variant ?? (i ? "secondary" : "primary"))
                  }
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
          {section.note ? <p className="ld-fine">{section.note}</p> : null}
          {section.bullets?.length ? <Checks items={section.bullets} /> : null}
        </div>
        {hasPicture ? (
          <div className="relative min-w-0">
            {section.photo && shot ? (
              <div className="relative">
                <Photo
                  priority
                  locale={site.locale}
                  photo={section.photo}
                  ratio="4 / 3"
                  sizes="(max-width: 899px) 92vw, 540px"
                />
                <Shot
                  priority
                  caption={false}
                  className="absolute -start-6 -bottom-8 w-[46%] max-md:start-3 max-md:w-[52%]"
                  shot={shot}
                  sizes="280px"
                  words={site.settings.land.status}
                />
              </div>
            ) : shot ? (
              <Shot
                priority
                shot={shot}
                sizes="(max-width: 899px) 92vw, 600px"
                words={site.settings.land.status}
              />
            ) : section.photo ? (
              <Photo
                priority
                locale={site.locale}
                photo={section.photo}
                ratio="4 / 3"
                sizes="(max-width: 899px) 92vw, 540px"
              />
            ) : section.pictogram ? (
              <div className="flex justify-center min-[900px]:justify-end">
                <Bars className="absolute -top-2 end-0 max-[899px]:hidden" size="lg" />
                <Picto
                  className="size-40! rounded-(--radius-lg) [&_svg]:size-24!"
                  pictogram={section.pictogram}
                  size="lg"
                />
              </div>
            ) : null}
          </div>
        ) : (
          <Bars className="abs end-(--ld-gutter) top-(--ld-sec) max-[899px]:hidden" size="lg" />
        )}
      </div>
    </section>
  );
}

/** `facts` — a strip of four product facts under the hero. A figure is a fact, never a result. */
export function Facts({ section, site }: SectionProps<FactsSection>) {
  return (
    <Section head={false} id={section.anchor ?? section._key} tight>
      <Eyebrow className="mb-6">{section.title ?? site.settings.labels.common.atAGlance}</Eyebrow>
      <dl className="ld-stats">
        {section.items.map((f) => (
          <div key={f.label} className="ld-stat">
            <dt className="ld-small order-2 text-muted">{f.label}</dt>
            <dd className="ld-stat-v order-1">{f.value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

/** `stats` — figures with their honesty note (an illustrative example says so). */
export function Stats({ section, site }: SectionProps<StatsSection>) {
  return (
    <Section section={section}>
      <dl className="ld-stats">
        {section.items.map((s) => (
          <div key={s.label} className="ld-stat">
            <dt className="ld-small order-2 text-muted">{s.label}</dt>
            <dd className="ld-stat-v order-1">{s.value}</dd>
          </div>
        ))}
      </dl>
      <p className="ld-fine mt-4 flex flex-wrap items-center gap-2">
        <Status kind="sample">{site.settings.labels.common.example}</Status>
        {section.note}
      </p>
    </Section>
  );
}

/** `featureGrid` — cards: a pictogram on its tile, a title, one or two sentences, sometimes a link. */
export function FeatureGrid({ section, site }: SectionProps<FeatureGridSection>) {
  return (
    <Section section={section}>
      <ul className={cn("ld-fgrid", COLS[section.columns ?? 3])}>
        {section.items.map((f) => {
          const inner = (
            <>
              <span className="flex w-full items-start justify-between gap-3">
                <Picto icon={f.icon} pictogram={f.pictogram} />
                {f.badge ? <Status kind="beta">{f.badge}</Status> : null}
              </span>
              <h3 className="ld-h3">{f.title}</h3>
              <p className="ld-small">{f.body}</p>
              {f.href ? (
                <MoreLabel className="mt-auto">{site.settings.labels.nav.learnMore}</MoreLabel>
              ) : null}
            </>
          );
          return (
            <li key={f.title} className="contents">
              {f.href ? (
                <SmartLink className="ld-feat" href={f.href} icon={false}>
                  {inner}
                </SmartLink>
              ) : (
                <div className="ld-feat">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
      {section.link ? (
        <More className="mt-8" href={section.link.href}>
          {section.link.label}
        </More>
      ) : null}
    </Section>
  );
}

/** `linkGrid` — cards that are links to other pages. */
export function LinkGrid({ section, site }: SectionProps<LinkGridSection>) {
  return (
    <Section section={section}>
      <ul className={cn("ld-fgrid", COLS[section.columns ?? 3])}>
        {section.items.map((l) => (
          <li key={l.href} className="contents">
            <SmartLink
              className="ld-feat"
              href={l.href}
              icon={false}
              newTabLabel={site.settings.labels.library.opensInNewTab}
            >
              <span className="flex w-full items-start justify-between gap-3">
                {l.pictogram || l.icon ? <Picto icon={l.icon} pictogram={l.pictogram} /> : <span />}
                {l.badge ? (
                  <Status kind={l.badge === site.settings.chrome.newBadge ? "new" : "coming"}>
                    {l.badge}
                  </Status>
                ) : null}
              </span>
              <h3 className="ld-h3">{l.title}</h3>
              <p className="ld-small">{l.body}</p>
            </SmartLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** `audienceGrid` — one card per kind of person: who, the headline for them, their points. */
export function AudienceGrid({ section }: SectionProps<AudienceGridSection>) {
  return (
    <Section section={section}>
      <ul className="ld-fgrid c4">
        {section.items.map((a) => (
          <li key={a.who} className="contents">
            <SmartLink className="ld-feat" href={a.href} icon={false}>
              <span className="flex w-full items-center justify-between gap-3">
                <Picto icon={a.icon} />
                <span className="ld-fine">{a.where}</span>
              </span>
              <span className="ld-label">{a.who}</span>
              <h3 className="ld-h3">{a.headline}</h3>
              <Checks className="text-muted" items={a.points} />
            </SmartLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** `faq` — questions as native disclosures, with FAQPage JSON-LD when the section asks for it. */
export function FaqBlock({ section }: SectionProps<FaqSection>) {
  return (
    <Section narrow section={section}>
      <Faq items={section.items} />
      {section.structuredData ? <JsonLd data={faqLd(section.items)} /> : null}
    </Section>
  );
}

/**
 * `cta` — the closing band (board LandCtaBand; the kit's cta snippets), the last section before the
 * footer: words on the start side (eyebrow, a display line with one word on the lime slab, one
 * sentence), the actions on the end side (the page's one lime action, then the second as an
 * flat secondary button, or a quiet link when the second action is `variant: "tertiary"`, as Oversight's
 * "How Oversight handles data") with the fine print under them (a fact only), the small speed bars
 * in the corner and a hairline texture on the lean. Light by default; `tone: "night"` draws it on
 * night (dark pages, or a page with no other dark band). Stacked on a phone. "Start free trial" is
 * never the lime one (owner, 15 Nov): the page's own primary leads.
 */
export function CtaBand({ section }: SectionProps<CtaSection>) {
  const id = section.anchor ?? section._key;
  const fine = section.fine;
  const night = section.tone === "night";
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("lk-cta", night && "dark")}
      data-ld-lime-slab=""
      id={id}
    >
      <Bars className="lk-cta-bars" size="sm" />
      <div className="ld-wrap lk-cta-grid">
        <div className="flex min-w-0 flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
        </div>
        <div className="lk-cta-act">
          <Cta block href={section.primary.href} size="lg">
            {section.primary.label}
          </Cta>
          {section.secondary?.variant === "tertiary" ? (
            <More href={section.secondary.href}>{section.secondary.label}</More>
          ) : section.secondary ? (
            <Cta block href={section.secondary.href} size="lg" variant="secondary">
              {section.secondary.label}
            </Cta>
          ) : null}
          {fine ? <p className="ld-fine text-muted">{fine}</p> : null}
        </div>
      </div>
    </section>
  );
}

/** `prose` — running text in blocks, with an optional contents list on the reading-start side. */
export function Prose({ section }: SectionProps<ProseSection>) {
  // Block headings sit under the section title when there is one, else directly under the h1.
  const Heading = section.title ? "h3" : "h2";
  const toc = section.tocLabel
    ? section.blocks.filter((b): b is typeof b & { anchor: string; heading: string } =>
        Boolean(b.anchor && b.heading),
      )
    : [];
  return (
    <Section section={section}>
      <div
        className={cn(
          "flex flex-col gap-10",
          toc.length
            ? "min-[1100px]:grid min-[1100px]:grid-cols-[16rem_minmax(0,1fr)] min-[1100px]:items-start min-[1100px]:gap-12"
            : "",
        )}
      >
        {toc.length ? (
          <nav
            aria-label={section.tocLabel}
            className="ld-feat gap-3! p-5! min-[1100px]:sticky min-[1100px]:top-24 min-[1100px]:max-h-[calc(100dvh-8rem)] min-[1100px]:overflow-y-auto"
          >
            <p className="ld-label">{section.tocLabel}</p>
            <ol className="flex flex-col gap-2 text-sm">
              {toc.map((b) => (
                <li key={b.anchor}>
                  <a
                    className="rounded-(--radius) text-muted underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    href={`#${b.anchor}`}
                  >
                    {b.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <div className="ld-prose flex min-w-0 flex-col gap-10">
          {section.blocks.map((b, i) => (
            <div
              key={b.anchor ?? b.heading ?? i}
              className={cn(
                "flex flex-col gap-3",
                b.anchor ? "scroll-mt-24" : "",
                b.boxed ? "ld-feat border-s-4 border-s-mark" : "",
              )}
              id={b.anchor}
            >
              {b.heading ? <Heading className="ld-h3">{b.heading}</Heading> : null}
              {b.paragraphs.map((p) => (
                <p key={p} className="ld-body text-muted">
                  {p}
                </p>
              ))}
              {b.bullets?.length ? <Checks className="text-muted" items={b.bullets} /> : null}
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}

/** `table` — a plain table of words, scrolling sideways inside its card on a narrow screen. */
export function Table({ section }: SectionProps<TableSection>) {
  return (
    <Section section={section}>
      {/* a keyboard stop with a name, so the sideways scroll on a phone is reachable (ACA-2264) */}
      <div
        aria-label={section.caption}
        className="ld-scroll-x ld-scroll-cue overflow-x-auto rounded-(--radius-lg) bg-surface shadow-(--surface-shadow)"
        role="region"
        tabIndex={0}
      >
        <table className="ld-compare min-w-[640px] [&_td]:text-start [&_th]:text-start">
          <caption className="sr-only">{section.caption}</caption>
          <thead>
            <tr>
              {section.columns.map((c) => (
                <th key={c} className="ld-label! normal-case!" scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {section.rows.map((r) => (
              <tr key={r.join("|")}>
                {r.map((cell, i) =>
                  i === 0 ? (
                    <th key={i} className="font-semibold!" scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={i} className="text-muted">
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {section.note ? <p className="ld-fine mt-3">{section.note}</p> : null}
    </Section>
  );
}

const VERDICT = {
  yes: { Icon: CircleCheck, word: "yes", cls: "ld-yes" },
  partial: { Icon: CircleMinus, word: "partly", cls: "ld-no" },
  no: { Icon: CircleXmark, word: "no", cls: "ld-no" },
} as const;

/** A comparison cell: its answer in words, the icon only repeats it. */
export function Verdict({
  cell,
  words,
}: {
  cell: ComparisonCell;
  words: Record<"yes" | "partly" | "no", string>;
}) {
  if (typeof cell === "object") return <span className="text-[13.5px]">{cell.text}</span>;
  const v = VERDICT[cell];
  return (
    <span className={v.cls}>
      <v.Icon aria-hidden="true" />
      {words[v.word]}
    </span>
  );
}

/** `comparison` — Academorix beside the usual alternatives; the highlighted column is ours. */
export function Comparison({ section, site }: SectionProps<ComparisonSection>) {
  return (
    <Section section={section}>
      {/* a keyboard stop with a name, so the sideways scroll on a phone is reachable (ACA-2264) */}
      <div
        aria-label={section.title}
        className="ld-scroll-x ld-scroll-cue overflow-x-auto rounded-(--radius-lg) bg-surface shadow-(--surface-shadow)"
        role="region"
        tabIndex={0}
      >
        <table className="ld-compare min-w-[640px]">
          <caption className="sr-only">{section.title}</caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">{site.settings.labels.common.capability}</span>
              </th>
              {section.columns.map((c) => (
                <th key={c.key} className={cn(c.highlight && "bg-accent-soft/60")} scope="col">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {section.rows.map((r) => (
              <tr key={r.feature}>
                <th scope="row">{r.feature}</th>
                {r.values.map((v, i) => (
                  <td key={i} className={cn(section.columns[i]?.highlight && "bg-accent-soft/60")}>
                    <Verdict cell={v} words={site.settings.labels.common} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {section.note ? <p className="ld-fine mt-3">{section.note}</p> : null}
    </Section>
  );
}

/**
 * `testimonials` — quotes, behind the publishing guard (ACA-124): an item is drawn only with its
 * signed consent on file or marked illustrative, and an illustrative one carries the visible
 * "Illustrative" label (words, not colour alone). The section is left out when nothing passes.
 */
export function Testimonials({ section, site }: SectionProps<TestimonialsSection>) {
  const shown = publishableTestimonials(section.items);
  if (!shown.length) return null;
  const sample = site.settings.labels.library.illustrative;
  return (
    <Section section={section}>
      <ul className="ld-fgrid">
        {shown.map(({ item: q, illustrative }) => (
          <li key={q.quote} className="contents">
            <figure className="ld-quote">
              {illustrative ? (
                <Status kind="sample" className="mb-3 self-start">
                  {sample}
                </Status>
              ) : null}
              <blockquote>{q.quote}</blockquote>
              <figcaption>
                <span className="text-sm">
                  <span className="block font-semibold">{q.name}</span>
                  <span className="block text-muted">{q.role}</span>
                </span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
      {section.note ? <p className="ld-fine mt-3">{section.note}</p> : null}
    </Section>
  );
}

/** `anchorNav` — chips that jump to sections further down the page. */
export function AnchorNav({ section }: SectionProps<AnchorNavSection>) {
  return (
    <div
      className={cn(
        "ld-sec tight flush-top",
        section.tone === "night" && "dark ld-band",
        section.tone === "muted" && "alt",
      )}
    >
      <nav aria-label={section.label} className="ld-wrap">
        <ul className="flex flex-wrap gap-2">
          {section.items.map((l) => (
            <li key={l.href}>
              <a
                className="ld-chip h-9! px-3.5! text-sm! font-medium hover:bg-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:h-11!"
                href={l.href}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export const LAND_CORE = {
  hero: Hero,
  accountDeletionRequest: AccountDeletionRequest,
  facts: Facts,
  stats: Stats,
  featureGrid: FeatureGrid,
  linkGrid: LinkGrid,
  audienceGrid: AudienceGrid,
  faq: FaqBlock,
  cta: CtaBand,
  prose: Prose,
  table: Table,
  comparison: Comparison,
  testimonials: Testimonials,
  anchorNav: AnchorNav,
};
