import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { LinkCard } from "@/src/components/ui/link-card";

/**
 * A tappable row inside a grouped card: icon, title, optional detail, trailing badge and chevron.
 * Draws the kit's `LinkCard` row (compact size).
 */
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
    <LinkCard
      variant="row"
      size="compact"
      first={first}
      {...(testID ? { testID } : {})}
      {...(icon ? { icon } : {})}
      {...(leading ? { leading } : {})}
      title={title}
      description={detail}
      trailing={trailing}
      onPress={onPress}
      {...(accessibilityLabel ? { accessibilityLabel } : {})}
    />
  );
}

/** A grouped list container matching `ListGroup`'s surface. */
export function RowGroup({ children }: { children: ReactNode }) {
  return (
    <View className="overflow-hidden rounded-md border border-border bg-surface">{children}</View>
  );
}
