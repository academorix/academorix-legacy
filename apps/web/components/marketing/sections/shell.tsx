import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { SectionBase, Tone } from "@/lib/marketing/content";

import { Display, Eyebrow } from "../display";

export const TONE: Record<Tone, string> = {
  default: "",
  muted: "bg-surface-secondary/60",
  night: "dark bg-background text-foreground",
};

/** Paints `mark` inside `title` in the mark colour (grass volt on paper, volt on night). */
export function MarkedTitle({ title, mark }: { title: string; mark?: string }) {
  if (!mark) return <>{title}</>;
  const i = title.indexOf(mark);
  if (i < 0) return <>{title}</>;
  return (
    <>
      {title.slice(0, i)}
      <span className="text-mark">{mark}</span>
      {title.slice(i + mark.length)}
    </>
  );
}

/**
 * The standard section frame for content sections: anchor, tone, gutter, max width, and the
 * eyebrow + display title + lede header when the section has a title.
 */
export function SectionShell({
  section,
  children,
  className,
  headerClassName,
  headerAside,
}: {
  section: SectionBase;
  children?: ReactNode;
  className?: string;
  headerClassName?: string;
  /** Rendered beside the header on wide screens (e.g. a toggle). */
  headerAside?: ReactNode;
}) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  return (
    <section
      aria-labelledby={section.title ? headingId : undefined}
      className={cn(
        "scroll-mt-20 overflow-hidden px-4 py-16 sm:px-6 md:py-[72px] lg:px-10",
        TONE[section.tone ?? "default"],
        className,
      )}
      id={id}
    >
      <div className="mx-auto max-w-7xl">
        {section.title ? (
          <div
            className={cn(
              "mb-10 flex flex-col gap-6 md:mb-12 lg:flex-row lg:items-end lg:justify-between",
              headerClassName,
            )}
          >
            <header className="flex max-w-3xl flex-col gap-3">
              {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
              <Display id={headingId}>
                <MarkedTitle mark={section.titleMark} title={section.title} />
              </Display>
              {section.lede ? (
                <p className="type-body-lg max-w-[72ch] text-muted">{section.lede}</p>
              ) : null}
            </header>
            {headerAside}
          </div>
        ) : null}
        {children}
      </div>
    </section>
  );
}

/** Standard surface card used across sections and mockups. */
export const cardCls = "rounded-[6px] bg-surface shadow-(--surface-shadow)";

/** Text link styling: grass volt on paper, volt on night (the `link` token). */
export const textLinkCls =
  "inline-flex items-center gap-1.5 rounded-(--radius) font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
