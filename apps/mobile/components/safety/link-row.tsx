import type { LucideIcon } from "lucide-react-native";
import { ChevronRight } from "lucide-react-native";
import { PressableFeedback } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";

/** A tappable row inside a grouped card: icon, title, optional detail, trailing badge and chevron. */
export function LinkRow({
  icon,
  leading,
  title,
  detail,
  trailing,
  onPress,
  accessibilityLabel,
  first = false,
  testID,
}: {
  testID?: string;
  /** The icon tile; leave out when a `leading` face is given. */
  icon?: LucideIcon;
  /** A face (athlete tile, staff photo, avatar) in place of the icon tile. */
  leading?: ReactNode;
  title: string;
  detail?: string | null;
  trailing?: ReactNode;
  onPress: () => void;
  accessibilityLabel?: string;
  first?: boolean;
}) {
  return (
    <PressableFeedback
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, detail].filter(Boolean).join(", ")}
      onPress={onPress}
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      {leading ??
        (icon ? (
          <View className="size-9 items-center justify-center rounded-md bg-surface-secondary">
            <Icon as={icon} size={18} color="muted" />
          </View>
        ) : null)}
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">{title}</Text>
        {detail ? (
          <Text numberOfLines={2} className="font-body text-sm text-muted">
            {detail}
          </Text>
        ) : null}
      </View>
      {trailing}
      <Icon as={ChevronRight} mirror size={16} color="muted" />
    </PressableFeedback>
  );
}

/** A grouped list container matching `ListGroup`'s surface. */
export function RowGroup({ children }: { children: ReactNode }) {
  return (
    <View className="overflow-hidden rounded-md border border-border bg-surface">{children}</View>
  );
}
