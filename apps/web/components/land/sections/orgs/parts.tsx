/**
 * Small parts the Enterprise page's sections share: the dark section with its hairline column
 * guides (`EntSec`), the label over a title (`EntLabel`) and the flag of the live data region.
 * The page is one of the two dark pages (owner, 15 Nov): every section carries the dark tokens
 * whatever the visitor's theme. Styles: styles/land/orgs.css (`en-*`).
 */
import { cn } from "@heroui/styles";
import { AE, BH, SA } from "country-flag-icons/react/3x2";
import type { ReactNode } from "react";

import type { EntLabel as EntLabelData } from "@/lib/marketing/content";

/** One section of the page: always dark, with the column guides and a hairline above it. */
export function EntSec({
  id,
  labelledBy,
  label,
  tight,
  flushBottom,
  className,
  children,
}: {
  id?: string;
  /** The id of the section's heading. */
  labelledBy?: string;
  /** An accessible name when the section has no heading. */
  label?: string;
  tight?: boolean;
  flushBottom?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      className={cn(
        "dark ld-band en-sec",
        tight && "tight",
        flushBottom && "flush-bottom",
        className,
      )}
      id={id}
    >
      <div className="en-in ld-wrap">{children}</div>
    </section>
  );
}

/** The label over a title: a slanted mark, the strong words, then a muted rest. */
export function EntLabel({ label, className }: { label: EntLabelData; className?: string }) {
  return (
    <p className={cn("en-label", className)}>
      <b>{label.lead}</b>
      {label.rest ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{label.rest}</span>
        </>
      ) : null}
    </p>
  );
}

const FLAGS = { AE, BH, SA } as const;

/** The flag of a country beside its name (decorative: the name says it). */
export function EntFlag({ country }: { country: string }) {
  const F = FLAGS[country as keyof typeof FLAGS];
  if (!F) return null;
  return (
    <span aria-hidden="true" className="en-flag">
      <F className="block size-full" />
    </span>
  );
}
