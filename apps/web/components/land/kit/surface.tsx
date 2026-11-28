/**
 * The surface ladder's shared parts (docs/standards/ui.md "Surfaces", "On the landing"; owner, 19 and
 * 28 Nov 2026: "why is each not in a card or container with a white background?"). A page has one
 * ground; only a section's heading, intro text and chrome sit on it. Every content group sits on a
 * surface: the surface token, ONE `border` edge, no shadow (styles/land.css, "15 · Surfaces").
 *
 * - `Surface`: one content group (a card, a panel, a player, a form).
 * - `ListGroup`: a list of rows on one surface, hairline dividers between the rows (a FAQ, figures,
 *   pillars, an index column, link rows).
 * - `SURFACE` / `LIST_GROUP`: the same looks as classes, for an element that is already the group
 *   (a `<dl>` of figures, a details list) and only needs to sit on the surface.
 *
 * Inside a surface, a pad or a cell is the surface tint (`--ld-tint`), never grey; the guard is
 * `scripts/check-surfaces.mjs`. Server components: no state.
 */
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

/** One content group on the surface: one edge, no shadow. */
export const SURFACE = "ld-surface";
/** A list of rows on one surface, hairlines between the rows. */
export const LIST_GROUP = "ld-surface ld-list-group";

export function Surface({
  children,
  className,
  id,
  label,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
  /** A name when the group is a landmark of its own (it is then a labelled `group`). */
  label?: string;
}) {
  return (
    <div
      aria-label={label}
      className={cn(SURFACE, className)}
      id={id}
      role={label ? "group" : undefined}
    >
      {children}
    </div>
  );
}

export function ListGroup({
  as = "ul",
  children,
  className,
  label,
}: {
  /** The list element: rows of links or points (`ul`, `ol`), or figures (`dl`). */
  as?: "ul" | "ol" | "dl" | "div";
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  const cls = cn(LIST_GROUP, className);
  switch (as) {
    case "ol":
      return (
        <ol aria-label={label} className={cls}>
          {children}
        </ol>
      );
    case "dl":
      return (
        <dl aria-label={label} className={cls}>
          {children}
        </dl>
      );
    case "div":
      return (
        <div aria-label={label} className={cls} role={label ? "group" : undefined}>
          {children}
        </div>
      );
    default:
      return (
        <ul aria-label={label} className={cls}>
          {children}
        </ul>
      );
  }
}
