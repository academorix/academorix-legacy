import { ArrowRight } from "@gravity-ui/icons";
import type { ReactNode } from "react";

/**
 * "A → B" that reads correctly in both directions. Each side is isolated (`<bdi>`), so a Latin
 * team name inside Arabic (or the reverse) cannot pull the arrow into its own run; the pair
 * then follows the page direction and the arrow flips with it — B sits after A in reading
 * order, and the arrow points at B, in English and in Arabic. (A bare "→" glyph never mirrors:
 * Unicode gives arrows no mirrored form.)
 */
export function FromTo({
  from,
  to,
  label = "to",
  className,
}: {
  from: ReactNode;
  to: ReactNode;
  /** Spoken between the two sides. */
  label?: string;
  className?: string;
}) {
  return (
    <span className={className}>
      <bdi>{from}</bdi>{" "}
      <ArrowRight
        aria-label={label}
        className="inline size-3.5 align-[-0.125em] text-muted rtl:-scale-x-100"
        role="img"
      />{" "}
      <bdi>{to}</bdi>
    </span>
  );
}
