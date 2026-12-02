import { Check } from "@gravity-ui/icons";
import { clsx } from "clsx";

/*
 * The chosen item's mark (apps/academorix/docs/src/internal/standards/ui.md "Selected / current": the accent-soft fill, its 1 px
 * accent-tint ring "and its mark (check, filled dot)"). The tint is not a contrast edge, so a chosen
 * item never shows by colour alone (WCAG 1.4.1, 1.4.11): an item whose words take the strong weight
 * needs nothing more, and every other one (an icon, a picture, a row or a card whose words keep their
 * own weight) shows this mark while it is chosen and nothing at rest.
 *
 *   inline  a tick at the end of a row or a card (the row's last flex item)
 *   corner  a filled dot in the top end corner of an icon button (its parent is `relative`)
 *   badge   a tick in a disc on the top end corner of a picture (its parent is `relative`)
 *
 * Drawn in accent-soft-foreground, which the accent gate holds at 4.5:1 on the accent-soft fill in
 * both modes; the badge's disc carries the fill's own colour back, so it reads on any picture.
 * `data-selected-mark` is what scripts/check-selected-ring.mjs looks for.
 */
export function SelectedMark({
  shown,
  placement = "inline",
  className,
}: {
  /** The item is chosen; nothing is drawn otherwise. */
  shown: boolean;
  placement?: "inline" | "corner" | "badge";
  className?: string;
}) {
  if (!shown) return null;
  if (placement === "corner") {
    return (
      <span
        aria-hidden
        className={clsx(
          "pointer-events-none absolute end-1 top-1 size-1.5 rounded-full bg-accent-soft-foreground",
          className,
        )}
        data-selected-mark=""
      />
    );
  }
  if (placement === "badge") {
    return (
      <span
        aria-hidden
        className={clsx(
          "pointer-events-none absolute end-1 top-1 grid size-5 place-items-center rounded-full bg-accent-soft-foreground text-accent-soft shadow-[0_0_0_2px_var(--accent-soft)]",
          className,
        )}
        data-selected-mark=""
      >
        <Check aria-hidden className="size-3.5" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={clsx("inline-flex shrink-0 text-accent-soft-foreground", className)}
      data-selected-mark=""
    >
      <Check aria-hidden className="size-4" />
    </span>
  );
}
