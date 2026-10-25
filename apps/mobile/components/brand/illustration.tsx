import { ILLUSTRATIONS, type IllustrationName } from "@academorix/brand/pictograms";
import { useThemeColor } from "heroui-native";
import { useMemo } from "react";
import { SvgXml } from "react-native-svg";
import { useCSSVariable } from "uniwind";

export type SpotName = Exclude<IllustrationName, "app-icon">;

/**
 * A brand spot illustration (`empty-week`, `team-pennant`) — flat, built from the pictogram
 * grammar, one volt block as the only colour. The page's CSS variables are mapped to theme
 * values: the line is the foreground, the rules take the border tone and the block takes
 * `mark` (grass-volt on paper, volt on night). Decorative: the empty-state title carries meaning.
 */
export function Illustration({ name, width = 240 }: { name: SpotName; width?: number }) {
  const [foreground, border] = useThemeColor(["foreground", "border"]);
  const mark = useCSSVariable("--color-mark");
  const svg: string | undefined = ILLUSTRATIONS[name];
  const xml = useMemo(
    () =>
      svg
        ?.replaceAll("var(--border)", border)
        .replaceAll("var(--mark)", typeof mark === "string" ? mark : foreground)
        .replaceAll("currentColor", foreground),
    [svg, border, mark, foreground],
  );
  // An unknown name (a stale caller) draws nothing rather than crashing the screen (MOB-012).
  if (!xml) return null;
  return (
    <SvgXml
      xml={xml}
      width={width}
      height={(width * 320) / 560}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
