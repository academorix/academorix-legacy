import Link from "fumadocs-core/link";
import type { ReactNode } from "react";

import type { GuideEntry } from "@/src/constants/catalog.constant";

import { GuideFrame } from "../guide-frame/guide-frame";

/** An English article standing in on /ar or /ru reads left to right, marked as English. */
export const englishIf = (fallback: boolean) =>
  fallback ? ({ dir: "ltr", lang: "en" } as const) : {};

/**
 * A guide card (ACA-2351): its 16:9 frame, then its title and one line, with optional words above
 * (`eyebrow`: the section) and below (`meta`: a "New" chip and date, or "Video"). The whole card is
 * one link; it takes the help centre's one hover and focus look (`.help-row`).
 */
export function GuideCard({
  guide,
  eyebrow,
  meta,
  description = true,
}: {
  guide: GuideEntry;
  eyebrow?: ReactNode;
  meta?: ReactNode;
  description?: boolean;
}) {
  const english = englishIf(!guide.translated);
  return (
    <Link className="help-row help-guide-card" href={guide.url}>
      <GuideFrame
        clip={guide.visual.clip}
        kind={guide.visual.frame}
        name={guide.visual.picture}
        size="card"
      />
      <span className="help-guide-text">
        {eyebrow ? <span className="text-xs text-fd-muted-foreground">{eyebrow}</span> : null}
        <span className="help-guide-title" {...english}>
          {guide.title}
        </span>
        {description && guide.description ? (
          <span className="text-sm text-fd-muted-foreground" {...english}>
            {guide.description}
          </span>
        ) : null}
        {meta ? <span className="help-guide-meta">{meta}</span> : null}
      </span>
    </Link>
  );
}

/**
 * A titled grid of guide cards: three a row on a desktop, two on a tablet, one on a phone. With
 * `rows`, a phone shows each card as a row (the frame at 112 px at the inline start, the words
 * beside it), as the Popular and New lists do.
 */
export function GuideGrid({
  title,
  id,
  rows,
  children,
}: {
  title: string;
  id: string;
  rows?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="not-prose mt-10 flex flex-col gap-4">
      <h2 className="help-display text-2xl font-semibold" id={id}>
        {title}
      </h2>
      <div className="help-guide-grid" data-rows={rows || undefined}>
        {children}
      </div>
    </section>
  );
}

/** A small word on a card: the section, or "Video". Text, so colour is never the only signal. */
export function GuideTag({ children }: { children: ReactNode }) {
  return <span className="help-tag">{children}</span>;
}

/** The "New" chip: the neutral v2 chip, the surface with one edge (lime means go, on or chosen). */
export function NewChip({ children }: { children: ReactNode }) {
  return <span className="help-chip">{children}</span>;
}
