import { Check } from "@gravity-ui/icons";
import type { ComponentType, ReactNode, SVGProps } from "react";

/*
 * ProofPoints (owner M2, 19 Nov): the ONE row of short facts that replaces every tiny-check row on
 * the site ("One owner and one due date per case"). A 20 px icon in a 32 px tinted tile in the
 * brand colour, then the sentence at BODY size (16 px, never a caption and never under 15 px),
 * left-aligned (start in Arabic). Two or four columns on a desktop, one on a phone; the icon is
 * decoration, the sentence is the content. The words always come from the caller. All of it is
 * `parts.css`.
 */
export interface ProofPoint {
  /** The sentence. One line is best, two at most. */
  text: ReactNode;
  /** Replaces the check (a point that is about something: a lock, a clock). Drawn at 20 px. */
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
}

export function ProofPoints({
  items,
  columns = 4,
  label,
  className,
}: {
  items: readonly ProofPoint[];
  /** Columns on a desktop; one on a phone, two from the tablet width. */
  columns?: 2 | 4;
  /** An accessible name for the list, when the section's heading does not already give one. */
  label?: string;
  className?: string;
}) {
  return (
    <ul
      aria-label={label}
      className={["proof-points", className].filter(Boolean).join(" ")}
      data-columns={columns}
    >
      {items.map((item, index) => {
        const Icon = item.icon ?? Check;
        return (
          <li className="proof-points__item" key={index}>
            <span aria-hidden className="proof-points__tile">
              <Icon className="proof-points__icon size-5" />
            </span>
            <span className="proof-points__text">{item.text}</span>
          </li>
        );
      })}
    </ul>
  );
}
