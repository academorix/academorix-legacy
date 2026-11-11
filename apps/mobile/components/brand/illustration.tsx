import {
  ILLUSTRATION_CANVAS,
  illustrationColours,
  illustrationSvg,
  type BrandIllustrationName,
} from "@academorix/brand/illustrations";
import { useMemo } from "react";
import { I18nManager } from "react-native";
import { SvgXml } from "react-native-svg";
import { useUniwind } from "uniwind";

export type SpotName = BrandIllustrationName;

/**
 * A brand illustration (`@academorix/brand/illustrations`; rule in docs/standards/ui.md,
 * "Illustrations"): solid filled shapes leaning forward, the slanted-bar motif, one object.
 * The same shapes the console draws; the colours are the brand's illustration tokens for the
 * current theme (ink on paper, brand lime on night), and the drawing mirrors in right-to-left
 * layouts. Decorative: the empty-state title carries the meaning.
 */
export function Illustration({ name, width = 240 }: { name: SpotName; width?: number }) {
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
