import type { ReactNode } from "react";

/*
 * THE feature thumbnail (owner, 19 Nov, I2): a composed miniature, not a crop of a full screen. ONE focal
 * element of the screen (a card, a list or a chart), whole and centred, at the section-card scale; at
 * most ONE edge fades (`fade`), and nothing is cut mid-word or mid-button (a line of text in it uses
 * `feature-thumb__text`, which ends in an ellipsis); a white surface with one edge on the ground; "Coming"
 * chips sit inside the padding, never on the frame edge. The type is the section-card step, never larger
 * than the page's body text. All of it is `parts.css`.
 */
export type FeatureThumbFade = "none" | "bottom" | "end";

export function FeatureThumb({
  children,
  chips,
  fade = "none",
  label,
  className,
}: {
  /** The one focal element, whole. */
  children: ReactNode;
  /** Small chips ("Coming", "Pro and up"): drawn inside the frame's padding, top, inline-start first. */
  chips?: ReactNode;
  /** The ONE edge that may fade, when the screen continues past the miniature. */
  fade?: FeatureThumbFade;
  /** What the miniature shows, for a screen reader (the miniature itself is decoration). */
  label?: string;
  className?: string;
}) {
  return (
    <figure
      aria-label={label}
      className={["feature-thumb", className].filter(Boolean).join(" ")}
      data-has-chips={chips ? "true" : undefined}
      style={{ margin: 0 }}
    >
      {chips ? <div className="feature-thumb__chips">{chips}</div> : null}
      <div
        aria-hidden={label ? true : undefined}
        className="feature-thumb__focal"
        data-fade={fade === "none" ? undefined : fade}
      >
        {children}
      </div>
    </figure>
  );
}
