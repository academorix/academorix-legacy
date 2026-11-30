import { View } from "react-native";
import { useCSSVariable } from "uniwind";

/**
 * The speed bar — a parallelogram at the brand's 12° lean (`--lean: -12deg`), filled with
 * `mark` (grass-volt on paper, volt on night). An ornament and section marker on energy 3
 * surfaces: it stands beside a headline on the reading-start side and never overlaps text.
 */
export function SpeedBar({
  width = 6,
  height = 24,
  className = "",
}: {
  width?: number;
  height?: number;
  className?: string;
}) {
  const mark = useCSSVariable("--color-mark");
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={className}
      style={{
        width,
        height,
        backgroundColor: typeof mark === "string" ? mark : undefined,
        transform: [{ skewX: "-12deg" }],
      }}
    />
  );
}
