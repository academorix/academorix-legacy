import type { ElementType, ReactNode } from "react";

/*
 * Numbers (owner, 15 Nov night). A big figure (KPI, score, count, a plan's price on its card) is
 * set in the display face, 900 italic, tabular. Amounts in tables and sentences are Barlow
 * tabular (`TABULAR`); codes and references are Geist Mono (`MONO`). Digits are Latin in every
 * language: the figure reads left to right, so pass an already formatted
 * string (`formatMoney`, `formatNumber`), never raw digits.
 */

/** Amounts in tables and sentences: the body face, tabular. */
export const TABULAR = "tabular-nums";
/** Codes and references: Geist Mono, tabular. */
export const MONO = "font-mono tabular-nums";

export interface FigureProps {
  children: ReactNode;
  as?: ElementType;
  className?: string;
}

/** A big figure. Size comes from the caller (a `type-*` role such as `type-display`). */
export function Figure({ as: Tag = "span", className, children }: FigureProps) {
  return (
    <Tag
      className={[
        "font-display font-black! italic! tabular-nums leading-none [font-variant-numeric:lining-nums_tabular-nums]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      dir="ltr"
      style={{ unicodeBidi: "isolate" }}
    >
      {children}
    </Tag>
  );
}
