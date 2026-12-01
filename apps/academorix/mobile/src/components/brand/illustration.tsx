import {
  ILLUSTRATION_CANVAS,
  illustrationColours,
  illustrationSvg,
  type BrandIllustrationName,
} from "@academorix/brand/illustrations";
import { useMemo } from "react";
import { I18nManager, useWindowDimensions } from "react-native";
import { SvgXml } from "react-native-svg";
import { useUniwind } from "uniwind";

import { illustrationWidth } from "./illustration-size";

export type SpotName = BrandIllustrationName;

/**
 * A brand illustration (`@academorix/brand/illustrations`; rule in apps/academorix/help/src/internal/standards/ui.md,
 * "Illustrations"): solid filled shapes leaning forward, the slanted-bar motif, one object.
 * The same shapes the console draws; the colours are the brand's illustration tokens for the
 * current theme (ink on paper, brand lime on night), and the drawing mirrors in right-to-left
 * layouts. Decorative: the empty-state title carries the meaning. On a short phone the drawing
 * shrinks (`illustrationWidth`), so a hero above a form never crowds it once the keyboard is up.
 */
export function Illustration({ name, width: asked = 240 }: { name: SpotName; width?: number }) {
  const { height: windowHeight } = useWindowDimensions();
  const width = illustrationWidth(asked, windowHeight);
  const { theme } = useUniwind();
  const dark = theme === "dark";
  const mirrored = I18nManager.isRTL;
  const xml = useMemo(
    () =>
      illustrationSvg(name, { colours: illustrationColours(dark ? "dark" : "light"), mirrored }),
    [name, dark, mirrored],
  );
  return (
    <SvgXml
      xml={xml}
      width={width}
      height={(width * ILLUSTRATION_CANVAS.height) / ILLUSTRATION_CANVAS.width}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
