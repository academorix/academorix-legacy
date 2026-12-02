/**
 * Small parts the integrations pages share: the words section reader, the slanted label, a
 * heading with its marked words, a provider's status chip, the provider card, the previous / next
 * pair and the closing band.
 */
import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";
import type { ReactNode } from "react";

import type {
  AnyDoc,
  IntegrationsCloseSection,
  IntegrationsNextSection,
  IntegrationsWordsSection,
} from "@/src/constants/marketing/content";
import { stripLocale } from "@/src/functions/i18n/locale.function";
import { DEMO_HREF } from "@/src/functions/marketing/site.function";

import { Bars, Eyebrow, Status, Title } from "../../kit/base";
import { Cta, type CtaVariant } from "../../kit/cta";
import type { SectionProps } from "../types";
import type { IntegrationEntry } from "./catalogue";
import { ProviderTile } from "./provider-mark";
import { splitMark } from "@/src/functions/marketing/mark-split.function";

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
 * included, is the flat secondary button (PAGE-TYPES section 10). The free trial points at the same
 * address as the demo, so the address alone cannot tell them apart: only the section's first
 * action (`index` 0) can be the lime one. The Arabic and Russian pages' addresses carry their
 * locale (`/ar/demo`), so the prefix is dropped before the comparison.
 */
export const variantFor = (href: string, index = 0): CtaVariant =>
  stripLocale(href) === DEMO_HREF && index === 0 ? "primary" : "secondary";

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
  const m = splitMark(title, mark);
  return (
    <Tag className={className} id={id}>
      {!m ? (
        title
      ) : (
        <>
          {m.before}
          <em className="ig-em">{m.mark}</em>
          {m.after}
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

/** `integrationsNext` — two plain related cards, with "see all" (no previous / next, owner 16 Nov). */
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
          {[section.prev, section.next].map((card) => (
            <Link className="ig-next-card" href={card.href} key={card.href}>
              <b>{card.title}</b>
              <p>{card.body}</p>
            </Link>
          ))}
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
              variant={section.quiet ? "secondary" : variantFor(a.href, i)}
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
