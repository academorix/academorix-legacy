/*
 * StripeRow: a row that belongs to a session, a team or a child carries its programme as a slanted
 * stripe on the start edge (kit: `mk-stripe`, without the wash; docs/standards/ui.md 5e "Accent and
 * sport": programme colours only on tags, stripes, dots, calendar blocks, chart series).
 *
 * Leading face slot, title, subtitle, trailing slot. With `onPress` the whole row is the one
 * target (44 pt at least), so the trailing slot should then hold a pill or a chevron, not a control.
 * The stripe mirrors to the right edge in right-to-left layouts, and its lean flips with it.
 */
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { leanSkew } from "@/components/ui/lean";
import { PROGRAMMES, type Programme } from "@/lib/programme";

export interface StripeRowProps {
  title: string;
  subtitle?: string;
  /** The row's programme; none = academy-wide, the accent. */
  programme?: Programme | undefined;
  /** A face (athlete tile, staff photo, avatar) or a pictogram. */
  leading?: ReactNode;
  /** A pill, a time, a chevron. */
  trailing?: ReactNode;
  onPress?: () => void;
  /** Spoken name of the row as a control; defaults to the title and subtitle. */
  accessibilityLabel?: string;
  /** What opening the row does, read after its name (only with `onPress`). */
  accessibilityHint?: string;
  testID: string;
  className?: string;
  /** More under the row, inside the same stripe (a card's body). Not with `onPress`: a pressable row holds no controls. */
  children?: ReactNode;
}

export function StripeRow({
  title,
  subtitle,
  programme,
  leading,
  trailing,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  testID,
  className = "",
  children,
}: StripeRowProps) {
  const stripe = programme ? PROGRAMMES[programme].solid : "bg-accent";
  const body = (
    <>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={`absolute inset-y-0 start-1.5 w-1.5 ${stripe}`}
        style={{ transform: [{ skewX: leanSkew() }] }}
      />
      <View className="min-h-14 flex-row items-center gap-3 py-2.5 pe-3 ps-5">
        {leading}
        <View className="min-w-0 flex-1 gap-0.5">
          <Text
            numberOfLines={2}
            maxFontSizeMultiplier={1.4}
            className="font-body-semibold text-base text-foreground"
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.4}
              className="font-body text-sm text-muted"
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {trailing}
      </View>
      {children ? <View className="gap-3 pb-3 pe-3 ps-5">{children}</View> : null}
    </>
  );
  const shell = `overflow-hidden rounded-lg border border-border bg-surface ${className}`;
  if (!onPress)
    return (
      <View testID={testID} className={shell}>
        {body}
      </View>
    );
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      className={shell}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      {body}
    </Pressable>
  );
}
