/**
 * `BrandBand`: the one full-bleed colour band the surface ladder allows (docs/standards/ui.md
 * "Surfaces", "On the landing"): the brand's lime closing slab. Every lime slab on the site is drawn
 * through this part, so the slab rules in styles/land.css (the panel, `data-ld-lime-slab`), the header's
 * volt watch (`shell/volt.ts`) and the surface guard (`scripts/check-surfaces.mjs`, which refuses a
 * `data-ld-lime-slab` written anywhere else) recognise it by the component, never by a list.
 * Server component.
 */
import type { CSSProperties, ReactNode } from "react";

export function BrandBand({
  id,
  labelledBy,
  className,
  style,
  motionTokens,
  children,
}: {
  id: string;
  /** The id of the band's heading. */
  labelledBy: string;
  className?: string;
  style?: CSSProperties;
  /** The motion kit's tokens for the band (`motion(...)["data-motion"]`). */
  motionTokens?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={className}
      data-ld-lime-slab=""
      data-motion={motionTokens}
      id={id}
      style={style}
    >
      {children}
    </section>
  );
}
