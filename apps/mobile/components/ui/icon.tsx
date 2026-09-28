import { useThemeColor } from "heroui-native";
import type { LucideIcon } from "lucide-react-native";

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
}: {
  as: LucideIcon;
  size?: number;
  color?: ThemeColor;
  rawColor?: string;
  strokeWidth?: number;
  fill?: string;
}) {
  const themed = useThemeColor(color);
  return (
    <Component
      size={size}
      color={rawColor ?? themed}
      strokeWidth={strokeWidth}
      fill={fill ?? "transparent"}
    />
  );
}
