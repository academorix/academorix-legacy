import { Button, type ButtonRootProps, type ButtonSize, type ButtonVariant } from "heroui-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import {
  busyAccessibilityState,
  busyContentClass,
  busyContentStyle,
  busyPress,
  type BusyAccessibilityState,
  type BusyButtonSize,
  type BusyButtonVariant,
} from "@/src/components/ui/busy-button-model";

// The model's written-out unions must stay the library's own.
type SameUnion<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const variantsMatch: SameUnion<BusyButtonVariant, ButtonVariant> = true;
const sizesMatch: SameUnion<BusyButtonSize, ButtonSize> = true;
void variantsMatch;
void sizesMatch;

/** The caller's own accessibility state when it is a plain object (the library also takes an animated value). */
function ownState(state: unknown): BusyAccessibilityState | undefined {
  if (typeof state !== "object" || state === null || "value" in state) return undefined;
  return state;
}

/** A HeroUI Native button that can be busy. */
export type BusyButtonProps = ButtonRootProps & {
  /** While true the spinner takes the label's place, the width holds and presses are ignored. */
  busy: boolean;
  children?: ReactNode;
};

/**
 * The one loading look for every phone button (ACA-3100; ui.md states table, "Loading"): HeroUI Native's `Button`
 * with a `busy` flag. While busy the button's content (label, icons) keeps its place but is not painted, so the
 * button keeps its width and its label stays the spoken name; the spinner sits centred in its place, in the colour
 * the variant gives its label; presses are ignored and the button reports `accessibilityState.busy`. Not busy, it is
 * the plain library button. Use it wherever a button waits on its own action; never draw a spinner beside or over a
 * visible label.
 *
 * Children are what `Button` takes (`Button.Label`, icons); a plain string becomes the label, as in the library.
 */
export function BusyButton(props: BusyButtonProps) {
  const { busy, children, ...buttonProps } = props;
  const { onPress, isDisabled, accessibilityState, variant, size } = buttonProps;
  const content =
    typeof children === "string" || typeof children === "number" ? (
      <Button.Label>{children}</Button.Label>
    ) : (
      children
    );
  return (
    <Button
      {...buttonProps}
      onPress={busyPress(busy, onPress)}
      accessibilityState={busyAccessibilityState({
        busy,
        isDisabled,
        accessibilityState: ownState(accessibilityState),
      })}
    >
      <View className={busyContentClass(size)} style={busyContentStyle(busy)}>
        {content}
      </View>
      {busy ? (
        <View
          className="absolute inset-0 items-center justify-center"
          style={{ pointerEvents: "none" }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <ButtonSpinner variant={variant} />
        </View>
      ) : null}
    </Button>
  );
}
