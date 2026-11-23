/**
 * Small parts of the company pages: a country flag (always beside the country's name, so it is
 * decorative), an icon from the shared set or the few extra glyphs the company boards draw, an
 * address drawn as a mail link, and a fact's label/value list.
 */
import {
  ArrowDownToLine,
  ArrowUpRightFromSquare,
  CircleQuestion,
  Display,
  Envelope,
  LayoutList,
  Pencil,
  Person,
  Picture,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AE, QA, SA } from "country-flag-icons/react/3x2";
import type { ComponentType, ReactNode, SVGProps } from "react";

import type { CompanyFlag, CompanyIconKey, IconKey } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { Picto } from "../../kit/base";

const EXTRA: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  question: CircleQuestion,
  pencil: Pencil,
  picture: Picture,
  display: Display,
  list: LayoutList,
  accessible: Person,
  download: ArrowDownToLine,
};

/** An icon by its key: the shared set, or one of the company boards' extra glyphs. */
export function CompanyIcon({ name }: { name: CompanyIconKey }) {
  const G = EXTRA[name];
  return G ? <G aria-hidden="true" /> : <Icon name={name as IconKey} />;
}

/** The kit's pictogram tile around a company icon. */
export function CompanyPicto({
  icon,
  size,
  className,
}: {
  icon?: CompanyIconKey;
  size?: "sm" | "lg";
  className?: string;
}) {
  if (!icon) return null;
  return (
    <Picto className={className} size={size}>
      <CompanyIcon name={icon} />
    </Picto>
  );
}

const FLAGS = { AE, QA, SA } as const;

/** A country flag. Decorative: the words beside it name the country. */
export function Flag({ code, className }: { code: CompanyFlag; className?: string }) {
  const F = FLAGS[code];
  if (!F) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block h-3.5 w-[21px] flex-none overflow-hidden rounded-[2px] align-[-2px] shadow-[0_0_0_1px_var(--separator)]",
        className,
      )}
    >
      <F className="block size-full" />
    </span>
  );
}

/** Flags in a row, or nothing. */
export function Flags({
  codes,
  className,
}: {
  codes?: readonly CompanyFlag[];
  className?: string;
}) {
  if (!codes?.length) return null;
  return (
    <span aria-hidden="true" className={cn("inline-flex items-center gap-1.5", className)}>
      {codes.map((c) => (
        <Flag key={c} code={c} />
      ))}
    </span>
  );
}

/**
 * An address as a mail link: the envelope, the address, and the new-tab mark (it opens the mail
 * app; docs/standards/ui.md "Action links and the new-tab mark"), with `newTabLabel` read out.
 */
export function MailLink({
  email,
  newTabLabel,
  className,
}: {
  email: string;
  newTabLabel?: string;
  className?: string;
}) {
  return (
    <a
      className={cn(
        "inline-flex min-h-8 items-center gap-2 rounded-(--radius) text-[15px] font-semibold text-foreground underline-offset-3 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:opacity-80",
        className,
      )}
      href={`mailto:${email}`}
    >
      <Envelope aria-hidden="true" className="size-4 flex-none text-muted" />
      <span className="min-w-0 break-all" dir="ltr">
        {email}
      </span>
      <NewTabMark label={newTabLabel} />
    </a>
  );
}

/** The new-tab mark after a link that leaves the page (a mail app, a download). */
export function NewTabMark({ label }: { label?: string }) {
  return (
    <>
      <ArrowUpRightFromSquare
        aria-hidden="true"
        className="size-3 flex-none opacity-70 rtl:-scale-x-100"
      />
      {label ? <span className="sr-only"> {label}</span> : null}
    </>
  );
}

/** Label/value facts in two columns (the label muted). */
export function Details({
  rows,
  className,
}: {
  rows: readonly { label: string; value: ReactNode }[];
  className?: string;
}) {
  if (!rows.length) return null;
  return (
    <dl
      className={cn(
        "m-0 grid w-full grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[15px] leading-normal",
        className,
      )}
    >
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-muted">{r.label}</dt>
          <dd className="m-0 min-w-0 font-medium break-words">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
