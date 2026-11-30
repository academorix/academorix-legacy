import { ColorSwatchPicker } from "@heroui/react";

/*
 * SwatchPicker — choose one colour from a few suggestions (the brand colour's swatches). HeroUI
 * `ColorSwatchPicker`: a listbox, one Tab stop, arrows move, Enter / Space choose. Each swatch is
 * named by its hex code (`aria-label`), and the chosen one shows a tick on top of its ring, so the
 * choice is never told by colour alone. A value that is none of the swatches (a colour typed or
 * picked by hand) selects nothing. Free colour entry stays with the HeroUI colour picker beside it.
 * Screens use this, never hand-made round buttons with `style={{ backgroundColor }}`.
 */

/** Matches no swatch: the listbox shows nothing chosen. */
const NONE = "#0000";

export function SwatchPicker({
  ariaLabel,
  colours,
  value,
  onChange,
  size = "lg",
  className,
}: {
  ariaLabel: string;
  /** Hex colours, in the order shown. */
  colours: readonly string[];
  /** The current colour (any string; compared to the swatches ignoring case). */
  value: string;
  /** Gets the chosen swatch exactly as written in `colours`. */
  onChange: (colour: string) => void;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const chosen = colours.find((c) => c.toUpperCase() === value.toUpperCase());
  return (
    <ColorSwatchPicker
      aria-label={ariaLabel}
      className={className}
      size={size}
      value={chosen ?? NONE}
      onChange={(c) => {
        const hex = c.toString("hex").toUpperCase();
        onChange(colours.find((s) => s.toUpperCase() === hex) ?? hex);
      }}
    >
      {colours.map((c) => (
        <ColorSwatchPicker.Item key={c} aria-label={c} color={c}>
          <ColorSwatchPicker.Swatch />
          <ColorSwatchPicker.Indicator />
        </ColorSwatchPicker.Item>
      ))}
    </ColorSwatchPicker>
  );
}
