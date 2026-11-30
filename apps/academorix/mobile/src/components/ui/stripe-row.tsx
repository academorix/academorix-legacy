import { stripBidiControls } from "@academorix/i18n";
/*
 * StripeRow: a row that belongs to a session, a team or a child carries its programme as a slanted
 * stripe on the start edge (kit: `mk-stripe`, without the wash; apps/academorix/docs/src/internal/standards/ui.md 5e "Accent and
 * sport": programme colours only on tags, stripes, dots, calendar blocks, chart series).
 *
 * Leading face slot, title, subtitle, trailing slot. With `onPress` the whole row is the one
 * target (44 pt at least) and shows the library press (scale and a soft neutral wash), so the trailing slot should then hold a pill or a chevron, not a control.
 * The stripe mirrors to the right edge in right-to-left layouts, and its lean flips with it.
 */
import { PressableFeedback } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View, type PressableProps } from "react-native";

import { leanSkew } from "@/src/components/ui/lean";
import { PROGRAMMES, type Programme } from "@/src/functions/programme.function";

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
  /**
   * More under a pressable row, inside the same card and stripe but outside the press target
   * (a meta line, inline action buttons). The row above it is still the one target.
   */
  footer?: ReactNode;
  /** The row is the one shown in a tablet detail pane: a link-coloured border and the selected state. */
  selected?: boolean;
  /** Draw the stripe (default). A row that belongs to nothing in particular passes `false`. */
  stripe?: boolean;
  /** A bolder title (an unread notification): a second signal besides any dot. */
  titleBold?: boolean;
  /** Lines of the subtitle before it is cut (default 1). */
  subtitleLines?: number;
  /**
   * Long press and custom accessibility actions of the pressable row (an inbox row's archive); also
   * a role other than the default button (a register tile is a `switch`) with its state.
   */
  pressableProps?: Pick<
    PressableProps,
    | "onLongPress"
    | "accessibilityActions"
    | "onAccessibilityAction"
    | "accessibilityRole"
    | "accessibilityState"
  >;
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
  footer,
  selected = false,
  stripe: showStripe = true,
  subtitleLines = 1,
  titleBold = false,
  pressableProps,
}: StripeRowProps) {
  const stripe = programme ? PROGRAMMES[programme].solid : "bg-accent";
  const mark = showStripe ? (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={`absolute inset-y-0 start-1.5 w-1.5 ${stripe}`}
      style={{ transform: [{ skewX: leanSkew() }] }}
    />
  ) : null;
  const head = (
    <View className="min-h-14 flex-row items-center gap-3 py-2.5 pe-3 ps-5">
      {leading}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.4}
          className={`${titleBold ? "font-body-bold" : "font-body-semibold"} text-base text-foreground`}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={subtitleLines}
            maxFontSizeMultiplier={1.4}
            className="font-body text-sm text-muted"
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
  const under = children ? <View className="gap-3 pb-3 pe-3 ps-5">{children}</View> : null;
  const foot = footer ? <View className="gap-3 pb-3 pe-3 ps-5">{footer}</View> : null;
  const shell = `overflow-hidden rounded-lg border ${selected ? "border-link" : "border-border"} bg-surface ${className}`;
  if (!onPress)
    return (
      <View testID={testID} className={shell}>
        {mark}
        {head}
        {under}
        {foot}
      </View>
    );
  const pressProps = {
    accessibilityRole: "button" as const,
    accessibilityLabel:
      accessibilityLabel ?? stripBidiControls(subtitle ? `${title}, ${subtitle}` : title),
    accessibilityHint,
    ...(selected ? { accessibilityState: { selected: true } } : {}),
    onPress,
    ...pressableProps,
  };
  // With a footer the card is a plain shell: only the row above the footer takes the press.
  if (footer)
    return (
      <View className={shell}>
        {mark}
        <PressableFeedback testID={testID} {...pressProps}>
          <PressableFeedback.Highlight />
          {head}
        </PressableFeedback>
        {foot}
      </View>
    );
  return (
    <PressableFeedback testID={testID} {...pressProps} className={shell}>
      <PressableFeedback.Highlight />
      {mark}
      {head}
      {under}
    </PressableFeedback>
  );
}
