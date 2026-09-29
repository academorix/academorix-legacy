import { useThemeColor } from "heroui-native";
import type { LucideIcon } from "lucide-react-native";
import { I18nManager, View } from "react-native";

/** Flips a directional glyph horizontally; applied only when the app is laid out RTL. */
const MIRRORED = { transform: [{ scaleX: -1 }] };

type ThemeColor =
  | "foreground"
  | "muted"
  | "accent"
  | "accent-foreground"
  | "link"
  | "danger"
  | "background"
  | "success"
  | "warning"
  | "success-soft-foreground"
  | "warning-soft-foreground"
  | "danger-soft-foreground";

export function Icon({
  as: Component,
  size = 22,
  color = "foreground",
  rawColor,
  strokeWidth = 1.75,
  fill,
  mirror = false,
}: {
  as: LucideIcon;
  size?: number;
  color?: ThemeColor;
  rawColor?: string;
  strokeWidth?: number;
  fill?: string;
  /**
   * A directional glyph (chevron-forward, send, reply, undo) that must point the other way in
   * RTL. Leave it off for non-directional icons — search, check, play, clock never mirror.
   */
  mirror?: boolean;
}) {
  const themed = useThemeColor(color);
  const glyph = (
    <Component
      size={size}
      color={rawColor ?? themed}
      strokeWidth={strokeWidth}
      fill={fill ?? "transparent"}
    />
  );
  // The flip goes on a wrapping View: on the Svg itself it becomes an SVG transform about the
  // origin and moves the glyph out of its own viewBox.
  return mirror && I18nManager.isRTL ? <View style={MIRRORED}>{glyph}</View> : glyph;
}
