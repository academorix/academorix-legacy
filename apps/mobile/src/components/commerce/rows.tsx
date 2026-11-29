import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { LinkCard } from "@/src/components/ui/link-card";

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

/**
 * A tappable list row: icon tile, title + detail, trailing slot and a chevron. Draws the kit's
 * `LinkCard` row (regular size); the hairline between rows is `RowDivider`.
 */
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
    <LinkCard
      variant="row"
      first
      {...(testID ? { testID } : {})}
      icon={icon}
      title={title}
      description={detail}
      trailing={trailing}
      onPress={onPress}
      {...(accessibilityLabel ? { accessibilityLabel } : {})}
    />
  );
}

/** Hairline between rows inside a `Card className="p-0"`. */
export function RowDivider() {
  return <View className="mx-4 h-px bg-border" />;
}
