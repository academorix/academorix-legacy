import type { LucideIcon } from "lucide-react-native";
import { X } from "lucide-react-native";
import type { ReactNode } from "react";
import { Button, LinkButton } from "heroui-native";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/src/components/ui/icon";

import {
  bannerBarClass,
  bannerRole,
  bannerShowsAction,
  bannerShowsDismiss,
  bannerTone,
  bannerTopPadding,
  type BannerRole,
  type BannerTone,
} from "./banner-bar-model";

export type BannerBarProps = {
  tone: BannerTone;
  /** Leads the line. Left out for a words-only bar. */
  icon?: LucideIcon;
  /** The line. A string is set in the bar's text style. */
  children: ReactNode;
  testID: string;
  /** A text action at the trailing side (44 pt target). Shows only with `onAction`. */
  actionLabel?: string;
  onAction?: () => void;
  actionTestID?: string;
  /** What the screen reader says for the action; default is the label. */
  actionAccessibilityLabel?: string;
  /** A close control (a cross, 44 pt). Shows only with `onDismiss`; `dismissLabel` is its name. */
  dismissLabel?: string;
  onDismiss?: () => void;
  dismissTestID?: string;
  /** `summary` by default, `alert` for danger; `none` for plain. */
  role?: BannerRole;
  /** What the screen reader says for the bar when it differs from the words. */
  accessibilityLabel?: string;
  /** Centres the words (a bar with no icon). */
  centered?: boolean;
  /** The tighter bottom padding (8 instead of 12). */
  snug?: boolean;
  /** Pads the top by the safe-area inset plus 8, for a bar that sits at the screen's top edge. Default true. */
  safeTop?: boolean;
};

/**
 * The slim full-width bar for an account-level state: an icon and one line, with an optional text
 * action and close control. The tone is the soft fill with the same-hue words, and the words always say
 * what the state is (colour is never the only signal). It decides markup only: when the bar shows and
 * what the buttons do stay with the screen.
 */
export function BannerBar({
  tone,
  icon,
  children,
  testID,
  actionLabel,
  onAction,
  actionTestID,
  actionAccessibilityLabel,
  dismissLabel,
  onDismiss,
  dismissTestID,
  role,
  accessibilityLabel,
  centered = false,
  snug = false,
  safeTop = true,
}: BannerBarProps) {
  const insets = useSafeAreaInsets();
  const { fg, iconColor } = bannerTone(tone);
  const showAction = bannerShowsAction(actionLabel, onAction);
  const showDismiss = bannerShowsDismiss(dismissLabel, onDismiss);
  return (
    <View
      testID={testID}
      accessibilityRole={bannerRole(tone, role)}
      accessibilityLabel={accessibilityLabel}
      className={`flex-row items-center gap-3 ${bannerBarClass(tone, snug)}`}
      style={safeTop ? { paddingTop: bannerTopPadding(insets.top) } : undefined}
    >
      {icon ? <Icon as={icon} size={20} color={iconColor} /> : null}
      {typeof children === "string" ? (
        <Text
          className={`flex-1 font-body text-sm leading-5 ${centered ? "text-center " : ""}${fg}`}
        >
          {children}
        </Text>
      ) : (
        children
      )}
      {showAction ? (
        <LinkButton
          size="sm"
          testID={actionTestID ?? `${testID}.action`}
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          className="h-auto min-h-11 px-2"
          hitSlop={6}
          onPress={onAction}
        >
          <LinkButton.Label className={`font-body-semibold text-sm underline ${fg}`}>
            {actionLabel}
          </LinkButton.Label>
        </LinkButton>
      ) : null}
      {showDismiss ? (
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          testID={dismissTestID ?? `${testID}.dismiss`}
          accessibilityLabel={dismissLabel}
          className="size-11"
          onPress={onDismiss}
        >
          <Icon as={X} size={18} color={iconColor} />
        </Button>
      ) : null}
    </View>
  );
}
