import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { Display, Eyebrow } from "./display";

/** A page section with the standard gutter, width and optional eyebrow + display heading. */
export function Section({
  id,
  eyebrow,
  title,
  lede,
  children,
  className,
  innerClassName,
}: {
  id?: string;
  eyebrow?: string;
  title?: ReactNode;
  lede?: ReactNode;
  children?: ReactNode;
  className?: string;
  innerClassName?: string;
}) {
  const headingId = id ? `${id}-heading` : undefined;
  return (
    <section
      aria-labelledby={title ? headingId : undefined}
      className={cn("scroll-mt-20 px-4 py-16 sm:px-6 md:py-[72px] lg:px-10", className)}
      id={id}
    >
      <div className={cn("mx-auto max-w-7xl", innerClassName)}>
        {title ? (
          <header className="mb-10 flex max-w-3xl flex-col gap-3 md:mb-12">
            {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
            <Display id={headingId}>{title}</Display>
            {lede ? <p className="type-body-lg max-w-[72ch] text-muted">{lede}</p> : null}
          </header>
        ) : null}
        {children}
      </div>
    </section>
  );
}
