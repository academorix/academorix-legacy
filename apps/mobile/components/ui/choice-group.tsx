import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { ChoiceChip, type ChoiceChipProps } from "@/components/ui/choice-chip";

import {
  choiceGroupRole,
  choiceRole,
  choiceTestID,
  isChoiceSelected,
  nextChoice,
  type ChoiceRole,
} from "./choice-chip-model";

export type ChoiceOption = {
  value: string;
  label: string;
  icon?: LucideIcon;
  count?: number;
  disabled?: boolean;
  disabledReason?: string;
  accessibilityLabel?: string;
  /** Overrides `testIDPrefix.value`. */
  testID?: string;
};

type Shared = {
  /** The group's accessibility name; also its visible heading when `showLabel` is set. */
  label: string;
  /** Show `label` as a heading above the chips (sheet forms). */
  showLabel?: boolean;
  testIDPrefix?: string;
  /** Test id of the group's wrapping row. */
  testID?: string;
  /** Applied to every chip (appearance, size, shape). */
  chip?: Pick<ChoiceChipProps, "appearance" | "size" | "shape">;
  /** Role for every chip; `radio` (or `checkbox` with `multiple`) when left out. */
  role?: ChoiceRole;
  /** Classes for the row of chips. Defaults to a wrapping row with 8 px gaps. */
  className?: string;
};

export type ChoiceGroupProps =
  | (Shared & {
      options: readonly ChoiceOption[];
      multiple?: false;
      value: string | null;
      onChange: (next: string) => void;
      children?: undefined;
    })
  | (Shared & {
      options: readonly ChoiceOption[];
      multiple: true;
      value: readonly string[];
      onChange: (next: readonly string[]) => void;
      children?: undefined;
    })
  | (Shared & {
      /** Chips the screen builds itself (each a `ChoiceChip`). */
      children: ReactNode;
      options?: undefined;
      multiple?: boolean;
      value?: undefined;
      onChange?: undefined;
    });

/**
 * A labelled, wrapping row of `ChoiceChip`s with the right group semantics: a radiogroup for a
 * single choice, a tablist for tabs, none for checkboxes (React Native has no checkbox-group
 * role). Pass `options` with `value` and `onChange` and the group builds the chips and works out
 * the next selection (`nextChoice`); pass `children` to lay out chips you build yourself.
 */
export function ChoiceGroup(props: ChoiceGroupProps) {
  const {
    label,
    showLabel,
    testIDPrefix,
    testID,
    chip,
    role,
    className = "flex-row flex-wrap gap-2",
    multiple,
  } = props;
  const r = choiceRole(multiple, role);
  const chips =
    props.options === undefined
      ? props.children
      : props.options.map((o) => {
          const selected = isChoiceSelected(
            props.value as string | null | readonly string[],
            o.value,
          );
          return (
            <ChoiceChip
              key={o.value}
              label={o.label}
              icon={o.icon}
              count={o.count}
              disabled={o.disabled}
              disabledReason={o.disabledReason}
              accessibilityLabel={o.accessibilityLabel}
              testID={choiceTestID(testIDPrefix, o.value, o.testID) ?? `choice.${o.value}`}
              selected={selected}
              role={r}
              {...chip}
              onPress={() => {
                const next = nextChoice(
                  props.value as string | null | readonly string[],
                  o.value,
                  multiple === true,
                  props.options.map((x) => x.value),
                );
                (props.onChange as (n: string | readonly string[]) => void)(next);
              }}
            />
          );
        });
  const row = (
    <View
      className={className}
      testID={testID}
      accessibilityRole={choiceGroupRole(r)}
      accessibilityLabel={label}
    >
      {chips}
    </View>
  );
  if (!showLabel) return row;
  return (
    <View className="gap-2">
      <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
      {row}
    </View>
  );
}
