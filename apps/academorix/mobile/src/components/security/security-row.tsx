import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { LinkCard } from "@/src/components/ui/link-card";

/*
 * One row of a calm security screen: a quiet icon tile, a title, one line under it and a trailing
 * slot (a status pill, a control). With `onPress` the row is the kit's `LinkCard` card: the whole row
 * is the one 44 pt target and a chevron closes it (mirrored right to left); without it the row is a
 * plain card and the trailing slot may hold a control of its own. No programme stripe, no motion
 * beyond the press.
 */
export function SecurityRow({
  icon,
  title,
  subtitle,
  trailing,
  onPress,
  accessibilityLabel,
  testID,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  onPress?: () => void;
  /** Spoken name of the row as a control; defaults to the title and subtitle. */
  accessibilityLabel?: string;
  testID: string;
}) {
  if (onPress)
    return (
      <LinkCard
        variant="card"
        testID={testID}
        icon={icon}
        title={title}
        description={subtitle}
        trailing={trailing}
        onPress={onPress}
        {...(accessibilityLabel ? { accessibilityLabel } : {})}
      />
    );
  return (
    <View
      testID={testID}
      className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2.5"
    >
      <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
        <Icon as={icon} size={20} color="foreground" />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.4}
          className="font-body-semibold text-base text-foreground"
        >
          {title}
        </Text>
        {subtitle ? (
          <Text maxFontSizeMultiplier={1.4} className="font-body text-sm text-muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}
