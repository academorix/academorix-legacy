import type { LucideIcon } from "lucide-react-native";
import { CircleAlert, Info, ShieldCheck, TriangleAlert } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";

type Tone = "info" | "success" | "warning" | "danger";

const TONE: Record<
  Tone,
  {
    box: string;
    fg: string;
    icon: LucideIcon;
    color:
      | "muted"
      | "success-soft-foreground"
      | "warning-soft-foreground"
      | "danger-soft-foreground";
  }
> = {
  info: {
    box: "border-border bg-surface-secondary",
    fg: "text-foreground",
    icon: Info,
    color: "muted",
  },
  success: {
    box: "border-success bg-success-soft",
    fg: "text-success-soft-foreground",
    icon: ShieldCheck,
    color: "success-soft-foreground",
  },
  warning: {
    box: "border-warning bg-warning-soft",
    fg: "text-warning-soft-foreground",
    icon: TriangleAlert,
    color: "warning-soft-foreground",
  },
  danger: {
    box: "border-danger bg-danger-soft",
    fg: "text-danger-soft-foreground",
    icon: CircleAlert,
    color: "danger-soft-foreground",
  },
};

/** A tinted banner with an icon + heading (colour never the only signal); tappable when `onPress`. */
export function Callout({
  tone,
  title,
  children,
  icon,
  onPress,
  accessibilityHint,
  role,
  testID,
}: {
  tone: Tone;
  title: string;
  children?: ReactNode;
  icon?: LucideIcon;
  onPress?: () => void;
  accessibilityHint?: string;
  /** `alert` for live safety banners. */
  role?: "alert";
  /** Maestro selector; a pressable callout defaults to `safety.callout.<tone>`. */
  testID?: string;
}) {
  const t = TONE[tone];
  const body = (
    <>
      <Icon as={icon ?? t.icon} size={20} color={t.color} />
      <View className="flex-1 gap-1">
        <Text className={`font-body-bold text-base ${t.fg}`}>{title}</Text>
        {typeof children === "string" ? (
          <Text className="font-body text-sm text-foreground">{children}</Text>
        ) : (
          children
        )}
      </View>
    </>
  );
  const cls = `flex-row gap-3 rounded-md border p-4 ${t.box}`;
  if (onPress)
    return (
      <PressableScale
        testID={testID ?? `safety.callout.${tone}`}
        accessibilityRole="button"
        accessibilityLabel={`${title}${typeof children === "string" ? `. ${children}` : ""}`}
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        className={cls}
      >
        {body}
      </PressableScale>
    );
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole={role}
      accessibilityLabel={`${title}${typeof children === "string" ? `. ${children}` : ""}`}
      className={cls}
    >
      {body}
    </View>
  );
}
