import { brandPalette, type TenantThemeInput } from "@academorix/theming";
import { useMemo } from "react";
import { parseColor } from "react-aria-components";

import { BRAND_SWATCHES } from "./brand-swatches";

/** React Aria's colour value for a stored hex / oklch string, or null. */
export function ariaColour(v: string) {
  try {
    return parseColor(v);
  } catch {
    return null;
  }
}

/**
 * The onboarding branding step's colour: the draft or saved theme's primary, else the resumed
 * answer, else the first swatch; its React Aria value, its palette and the live preview input.
 *
 * Each one keeps its identity while the colour (and `base`) stay the same. The step hands
 * `previewInput` to the theme provider in an effect, and the provider re-renders the step: a
 * value rebuilt on every render set the provider's state on every render, an endless loop
 * (ACA-2468, React #185). So the colour is parsed once per colour string, and the palette and the
 * preview depend on strings and memoised values only.
 */
export function useBrandColour(base: TenantThemeInput, answered: string | null) {
  const color = base.primary ?? answered ?? BRAND_SWATCHES[0]!;
  const picked = useMemo(() => ariaColour(color), [color]);
  const hex = picked?.toString("hex") ?? color;
  const palette = useMemo(() => brandPalette(hex), [hex]);
  const previewInput = useMemo<TenantThemeInput | null>(
    () => (palette ? { ...base, primary: color } : null),
    [palette, base, color],
  );
  return { color, picked, palette, previewInput };
}
