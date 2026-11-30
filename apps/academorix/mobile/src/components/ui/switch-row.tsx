import { ListGroup, Switch } from "heroui-native";
import { Lock } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";

import { switchRowLayout, switchRowState } from "./switch-row-state";

export type SwitchRowProps = {
  title: ReactNode;
  /** A line under the title. Left out when empty. */
  description?: ReactNode;
  selected: boolean;
  onSelectedChange: (next: boolean) => void;
  /** Disables the switch and, when the row is the switch, reads out in its state. */
  disabled?: boolean;
  /** Shows a lock instead of the switch (a setting the person cannot change). */
  locked?: boolean;
  /** What the screen reader says for the switch. */
  accessibilityLabel: string;
  /** A hint the screen reader adds after the switch's label. */
  accessibilityHint?: string;
  /** Test id of the row. */
  testID?: string;
  /** Test id of the switch. */
  switchTestID?: string;
  /** Extra content under the description, inside the text column. */
  children?: ReactNode;
  /** Something that leads the row: an icon, a tile, a numbered ring. */
  leading?: ReactNode;
  /** Replaces the switch, for example a read-only pill. Lists only. */
  trailing?: ReactNode;
  /**
   * When set, the whole row is the switch (role "switch", state `checked`) and pressing it runs
   * this. A plain row then draws as one pressable with the kit's press feedback.
   */
  onRowPress?: () => void;
  /** Stops the row itself being pressed (the switch keeps its own `disabled`). */
  blockRow?: boolean;
  /** The row's own label when it differs from the switch's. */
  rowAccessibilityLabel?: string;
  rowAccessibilityHint?: string;
  /**
   * "list" (default) renders a `ListGroup.Item` and goes inside a `ListGroup`. "plain" renders a
   * bare row with the text left and the switch right, for forms and cards.
   */
  variant?: "list" | "plain";
  /** Plain only: classes added to the row container. */
  className?: string;
  /** Plain only: classes for the title text. */
  titleClassName?: string;
  /** Plain only: classes for the description text. */
  descriptionClassName?: string;
  /** Plain only: caps how far the title and description grow with the system text size. */
  maxFontSizeMultiplier?: number;
};

/**
 * One toggle row: a title, an optional description and a switch on the trailing side. The list
 * form is the native settings row (HeroUI `ListGroup.Item`); the plain form is the same row for
 * cards and forms. Whatever the screen wants to do on change stays in `onSelectedChange` (and
 * `onRowPress`): this piece decides only the markup and the accessibility props.
 */
export function SwitchRow({
  title,
  description,
  selected,
  onSelectedChange,
  disabled,
  locked,
  accessibilityLabel,
  accessibilityHint,
  testID,
  switchTestID,
  children,
  leading,
  trailing,
  onRowPress,
  blockRow,
  rowAccessibilityLabel,
  rowAccessibilityHint,
  variant = "list",
  className = "",
  titleClassName = "font-body text-sm text-foreground",
  descriptionClassName = "font-body text-xs text-muted",
  maxFontSizeMultiplier,
}: SwitchRowProps) {
  const s = switchRowState({
    selected,
    disabled,
    locked,
    pressable: onRowPress !== undefined,
    hasRowLabel: rowAccessibilityLabel !== undefined,
  });
  const hasDescription = description !== undefined && description !== null && description !== false;
  const hasChildren = children !== undefined && children !== null && children !== false;
  const layout = switchRowLayout({
    variant,
    hasLeading: leading !== undefined && leading !== null && leading !== false,
    hasDescription,
    hasChildren,
    pressable: onRowPress !== undefined,
    locked,
  });
  const control = locked ? (
    <Icon as={Lock} size={16} color="muted" />
  ) : trailing !== undefined ? (
    trailing
  ) : (
    <Switch
      testID={switchTestID}
      isSelected={selected}
      isDisabled={s.switchDisabled}
      onSelectedChange={onSelectedChange}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
    />
  );

  if (variant === "plain") {
    const body = (
      <>
        {layout.leading ? leading : null}
        {layout.textColumn ? (
          <View className="min-w-0 flex-1">
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier} className={titleClassName}>
              {title}
            </Text>
            {hasDescription ? (
              <Text maxFontSizeMultiplier={maxFontSizeMultiplier} className={descriptionClassName}>
                {description}
              </Text>
            ) : null}
            {children}
          </View>
        ) : (
          <Text
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            className={`min-w-0 flex-1 ${titleClassName}`}
          >
            {title}
          </Text>
        )}
        {control}
      </>
    );
    const rowClass = `flex-row items-center justify-between gap-3 ${className}`;
    if (layout.pressableRow && onRowPress) {
      return (
        <PressableScale
          testID={testID ?? "switchRow"}
          accessibilityRole={s.rowRole ?? "switch"}
          accessibilityLabel={rowAccessibilityLabel ?? accessibilityLabel}
          accessibilityHint={rowAccessibilityHint}
          accessibilityState={s.rowState}
          disabled={blockRow}
          onPress={onRowPress}
          className={rowClass}
        >
          {body}
        </PressableScale>
      );
    }
    return (
      <View className={rowClass} testID={testID}>
        {body}
      </View>
    );
  }

  return (
    <ListGroup.Item
      testID={testID}
      accessible={s.rowAccessible}
      accessibilityRole={s.rowRole}
      accessibilityLabel={rowAccessibilityLabel ?? (onRowPress ? accessibilityLabel : undefined)}
      accessibilityHint={rowAccessibilityHint}
      accessibilityState={s.rowState}
      disabled={blockRow}
      onPress={s.rowRole ? onRowPress : undefined}
    >
      {layout.leading ? <ListGroup.ItemPrefix>{leading}</ListGroup.ItemPrefix> : null}
      <ListGroup.ItemContent>
        <ListGroup.ItemTitle className="font-body-semibold">{title}</ListGroup.ItemTitle>
        {hasDescription ? (
          <ListGroup.ItemDescription className="font-body">{description}</ListGroup.ItemDescription>
        ) : null}
        {children}
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>{control}</ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}
