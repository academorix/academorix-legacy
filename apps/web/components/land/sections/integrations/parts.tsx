/**
 * Small parts the integrations pages share: the words section reader, the slanted label, a
 * heading with its marked words, a provider's status chip, the provider card, the previous / next
 * pair and the closing band.
 */
import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";
import type { ReactNode } from "react";

import type {
  AnyDoc,
  IntegrationsCloseSection,
  IntegrationsNextSection,
  IntegrationsWordsSection,
} from "@/lib/marketing/content";
import { DEMO_HREF } from "@/lib/marketing/site";

import { Bars, Eyebrow, Status, Title } from "../../kit/base";
import { Cta, type CtaVariant } from "../../kit/cta";
import type { SectionProps } from "../types";
import type { IntegrationEntry } from "./catalogue";
import { ProviderTile } from "./provider-mark";

/** The page's `integrationsWords` section (every integrations document carries one). */
export function wordsOf(doc: AnyDoc): IntegrationsWordsSection | null {
  return (
    (doc.sections.find((s) => s._type === "integrationsWords") as
      | IntegrationsWordsSection
      | undefined) ?? null
  );
}

export const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));

export const categoryName = (words: IntegrationsWordsSection | null, key: string) =>
  words?.categories.find((c) => c.key === key)?.name ?? "";

export const entryWords = (words: IntegrationsWordsSection | null, slug: string) =>
  words?.entries.find((e) => e.slug === slug) ?? { slug, blurb: "", price: "" };

/**
 * "Book a demo" is the page body's one lime action; every other action, the free trial
 * included, is the outline button (PAGE-TYPES section 10). The free trial points at the same
 * address as the demo, so the address alone cannot tell them apart: only the section's first
 * action (`index` 0) can be the lime one.
 */
export const variantFor = (href: string, index = 0): CtaVariant =>
  href === DEMO_HREF && index === 0 ? "primary" : "outline";

/** A display heading whose marked words are painted in the mark colour (the board's `em`). */
export function MarkedHeading({
  as: Tag = "h2",
  className,
  id,
  title,
  mark,
}: {
  as?: "h1" | "h2";
  className: string;
  id?: string;
  title: string;
  mark?: string;
}) {
  const i = mark ? title.indexOf(mark) : -1;
  return (
    <Tag className={className} id={id}>
      {i < 0 || !mark ? (
        title
      ) : (
        <>
          {title.slice(0, i)}
          <em className="ig-em">{mark}</em>
          {title.slice(i + mark.length)}
        </>
      )}
    </Tag>
  );
}

/** The slanted label over a section ("The same controls everywhere"). */
export function SlashLabel({ children }: { children: ReactNode }) {
  return <p className="ig-label">{children}</p>;
}

/** A provider's status chip, from the catalogue. Live and Coming always carry an icon. */
export function EntryStatus({
  entry,
  words,
  className,
}: {
  entry: Pick<IntegrationEntry, "status">;
  words: IntegrationsWordsSection | null;
  className?: string;
}) {
  return entry.status === "live" ? (
    <Status className={className} kind="ok">
      {words?.live}
    </Status>
  ) : (
    <Status className={className} kind="coming">
      {words?.coming}
    </Status>
  );
}

/** A provider card: logo, name, one line, status and price line. The whole card is the link. */
export function ProviderCell({
  entry,
  words,
  className,
}: {
  entry: IntegrationEntry;
  words: IntegrationsWordsSection | null;
  className?: string;
}) {
  const w = entryWords(words, entry.slug);
  const status = entry.status === "live" ? words?.live : words?.coming;
  return (
    <Link
      aria-label={fill(words?.cardLabel ?? "{name}", { name: entry.name, status: status ?? "" })}
      className={cn("ig-cell", className)}
      href={`/integrations/${entry.slug}`}
    >
      <span className="ig-cell-h">
        {/* No approved mark (UAE PASS, our own webhooks and API): the name stands alone. */}
        {entry.mark ? <ProviderTile entry={entry} /> : null}
        <span className="min-w-0">
          <b>{entry.name}</b>
          <small>{words?.by}</small>
        </span>
      </span>
      <p>{w.blurb}</p>
      <span className="ig-cell-f">
        <EntryStatus entry={entry} words={words} />
        <small>{w.price}</small>
      </span>
    </Link>
  );
}

/** `integrationsNext` — the previous and next pages, with "see all". */
export function IntegrationsNext({ section }: SectionProps<IntegrationsNextSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ig-next" id={id}>
      <div className="ld-wrap">
        <div className="ig-next-head">
          <h2 id={`${id}-heading`}>{section.title}</h2>
          <Link className="ld-more" href={section.link.href}>
            {section.link.label}
            {/* rtl-physical: the arrow is mirrored in land.css ([dir="rtl"] .ld-more svg) */}
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
        <div className="ig-next-grid">
          <Link className="ig-next-card" href={section.prev.href} rel="prev">
            <span className="ig-next-dir">
              <ArrowLeft aria-hidden="true" className="rtl:-scale-x-100" />
              {section.previousLabel}
            </span>
            <b>{section.prev.title}</b>
            <p>{section.prev.body}</p>
          </Link>
          <Link className="ig-next-card is-next" href={section.next.href} rel="next">
            <span className="ig-next-dir">
              {section.nextLabel}
              <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
            </span>
            <b>{section.next.title}</b>
            <p>{section.next.body}</p>
          </Link>
        </div>
      </div>
    </section>
  );
}

/** `integrationsClose` — the closing band before the footer. */
export function IntegrationsClose({ section }: SectionProps<IntegrationsCloseSection>) {
  const id = section.anchor ?? section._key;
  const actions = [section.primary, section.secondary].filter((a): a is NonNullable<typeof a> =>
    Boolean(a),
  );
  return (
    <section aria-labelledby={`${id}-heading`} className="ig-close" data-ld-lime-slab="" id={id}>
      <Bars className="ig-close-bars" size="sm" />
      <div className="ld-wrap ig-close-grid">
        <div className="flex min-w-0 flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
        </div>
        <div className="ig-close-act">
          {actions.map((a, i) => (
            <Cta
              key={a.href + a.label}
              block
              href={a.href}
              size="lg"
              variant={section.quiet ? "outline" : variantFor(a.href, i)}
            >
              {a.label}
            </Cta>
          ))}
          {section.fine ? <p className="ld-fine text-center">{section.fine}</p> : null}
        </div>
      </div>
    </section>
  );
}

/** `integrationsWords` draws nothing: the other sections of the page read it. */
export function IntegrationsWords() {
  return null;
}
