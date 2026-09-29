import { PICTOGRAMS, strokeForSize, type PictogramName } from "@academorix/brand/pictograms";
import { useThemeColor } from "heroui-native";
import Svg, { Circle, Ellipse, Path } from "react-native-svg";

/** Every pictogram on the 24 grid (the filled 64-unit `symbol` is the logo, not a pictogram). */
export type PictoName = Exclude<PictogramName, "symbol">;

/** Theme roles a pictogram may take — one colour, never volt on light (`link` handles that). */
export type PictogramColor =
  | "foreground"
  | "muted"
  | "link"
  | "accent-foreground"
  | "danger"
  | "warning"
  | "success";

/**
 * A brand pictogram (system v2): 24px grid, square caps, miter joins, and a stroke that steps
 * with size (1.5px at 16, 2px at 20/24, 2.5px at 32). One colour: the label's colour on a tag,
 * `muted` when idle, `link` when active. `active` fills the same silhouette (closed circles).
 * Decorative by default — pass `label` when the icon is the only carrier of meaning.
 */
export function Pictogram({
  name,
  size = 24,
  color = "foreground",
  rawColor,
  active = false,
  label,
}: {
  name: PictoName;
  size?: 16 | 20 | 24 | 32;
  color?: PictogramColor;
  /** A resolved colour (e.g. a programme's label colour) instead of a theme role. */
  rawColor?: string;
  active?: boolean;
  label?: string;
}) {
  const themed = useThemeColor(color);
  const stroke = rawColor ?? themed;
  const width = strokeForSize(size);
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={stroke}
      strokeWidth={width}
      strokeLinecap="square"
      strokeLinejoin="miter"
      accessible={!!label}
      accessibilityRole={label ? "image" : undefined}
      accessibilityLabel={label}
      accessibilityElementsHidden={!label}
      importantForAccessibility={label ? "yes" : "no-hide-descendants"}
    >
      {PICTOGRAMS[name].map((shape, i) =>
        shape.tag === "circle" ? (
          <Circle key={i} cx={shape.cx} cy={shape.cy} r={shape.r} fill={active ? stroke : "none"} />
        ) : shape.tag === "ellipse" ? (
          // An open outline even when active: the tennis racket head frames its strings.
          <Ellipse key={i} cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} fill="none" />
        ) : (
          <Path key={i} d={shape.d} />
        ),
      )}
    </Svg>
  );
}
