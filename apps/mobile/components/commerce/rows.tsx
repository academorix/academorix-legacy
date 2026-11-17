import type { LucideIcon } from "lucide-react-native";
import { ChevronRight } from "lucide-react-native";
import { PressableFeedback } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";

/** Label / value line for totals and facts. */
export function KeyValue({
  label,
  value,
  tone,
  strong,
}: {
  label: string;
  value: string;
  tone?: "danger" | "success" | "muted";
  strong?: boolean;
}) {
  const color =
    tone === "danger"
      ? "text-danger"
      : tone === "success"
        ? "text-success"
        : tone === "muted"
          ? "text-muted"
          : "text-foreground";
  return (
    <View className="flex-row justify-between gap-3">
      <Text
        className={`shrink text-sm ${strong ? "font-body-semibold text-foreground" : "font-body text-muted"}`}
      >
        {label}
      </Text>
      <Text
        className={`text-sm ${strong ? "font-heading-semibold text-base" : "font-body-medium"} ${color}`}
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {value}
      </Text>
    </View>
  );
}

/** A tappable list row: icon tile, title + detail, trailing slot and a chevron. */
export function NavRow({
  icon,
  title,
  detail,
  trailing,
  onPress,
  accessibilityLabel,
  testID,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  trailing?: ReactNode;
  onPress: () => void;
  accessibilityLabel?: string;
  testID?: string;
}) {
  return (
    <PressableFeedback
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, detail].filter(Boolean).join(", ")}
      onPress={onPress}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
        <Icon as={icon} size={18} color="muted" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
          {title}
        </Text>
        {detail ? (
          <Text numberOfLines={2} className="font-body text-xs text-muted">
            {detail}
          </Text>
        ) : null}
      </View>
      {trailing}
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}

/** Hairline between rows inside a `Card className="p-0"`. */
export function RowDivider() {
  return <View className="mx-4 h-px bg-border" />;
}
