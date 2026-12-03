import {
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  Separator,
  TextArea,
  TextField,
  useThemeColor,
} from "heroui-native";
import { Check, type LucideIcon } from "lucide-react-native";
import { Fragment } from "react";
import { Pressable, Text, View, type KeyboardTypeOptions } from "react-native";

import { useToneColor } from "@/src/components/status-chips/status-chips";
import type { Tone } from "@/src/functions/map-view.function";

/*
 * The pieces the official's sheets share (M3, ACA-1331; the same pieces as the inspector's visit,
 * ACA-1329): a word on a chip with its icon, a list of choices that reads as radio buttons or
 * check boxes to a screen reader, a sheet's own title and one labelled field. The tone of a chip is
 * never the only signal: it always carries its word.
 */

const CHIP_COLOR: Record<Tone, "success" | "warning" | "danger" | "default" | "accent"> = {
  success: "success",
  warning: "warning",
  danger: "danger",
  default: "default",
  accent: "accent",
};

/** A word on a soft chip, with its icon: the tone is never the only signal. */
export function WordChip({
  tone,
  icon: Icon,
  label,
}: {
  tone: Tone;
  icon?: LucideIcon;
  label: string;
}) {
  const color = useToneColor(tone);
  return (
    <Chip color={CHIP_COLOR[tone]} size="sm" variant="soft">
      {Icon ? <Icon color={color} size={14} /> : null}
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

/**
 * Choices as rows on one surface: a radio group, or check boxes with `multiple`. The chosen rows
 * carry the lime check and say "selected" to a screen reader.
 */
export function ChoiceRows<T extends string>({
  label,
  options,
  selected,
  onToggle,
  multiple = false,
  disabled = false,
}: {
  label: string;
  options: readonly ChoiceOption<T>[];
  selected: readonly T[];
  onToggle: (value: T) => void;
  multiple?: boolean;
  disabled?: boolean;
}) {
  const accent = useThemeColor("accent");
  return (
    <View accessibilityLabel={label} accessibilityRole={multiple ? undefined : "radiogroup"}>
      <View className="rounded-xl bg-surface">
        {options.map((option, i) => {
          const on = selected.includes(option.value);
          return (
            <Fragment key={option.value}>
              {i > 0 ? <Separator /> : null}
              <Pressable
                accessibilityLabel={
                  option.description ? `${option.label}, ${option.description}` : option.label
                }
                accessibilityRole={multiple ? "checkbox" : "radio"}
                accessibilityState={{ checked: on, disabled }}
                className="min-h-12 flex-row items-center gap-3 px-4 py-2 active:bg-default"
                disabled={disabled}
                onPress={() => onToggle(option.value)}
              >
                <View className="flex-1 gap-0.5">
                  <Text className="font-body-medium text-base text-foreground">{option.label}</Text>
                  {option.description ? (
                    <Text className="font-body text-xs text-muted">{option.description}</Text>
                  ) : null}
                </View>
                {on ? <Check color={accent} size={20} /> : <View className="size-5" />}
              </Pressable>
            </Fragment>
          );
        })}
      </View>
    </View>
  );
}

/** A sheet's own title (the sheets have no header bar). */
export function SheetTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View className="gap-1 pb-2">
      <Text accessibilityRole="header" className="font-heading-bold text-xl text-foreground">
        {title}
      </Text>
      {subtitle ? <Text className="font-body text-sm text-muted">{subtitle}</Text> : null}
    </View>
  );
}

/** One labelled field of a sheet: a line, or a box for a few sentences with `multiline`. */
export function WordsField({
  label,
  value,
  onChangeText,
  multiline = false,
  error,
  description,
  keyboardType,
  maxLength,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  multiline?: boolean;
  error?: string | null;
  description?: string;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  placeholder?: string;
}) {
  const shared = {
    accessibilityLabel: label,
    value,
    onChangeText,
    ...(maxLength !== undefined ? { maxLength } : {}),
    ...(placeholder !== undefined ? { placeholder } : {}),
  };
  return (
    <TextField isInvalid={Boolean(error)}>
      <Label>{label}</Label>
      {multiline ? (
        <TextArea numberOfLines={4} {...shared} />
      ) : (
        <Input {...shared} {...(keyboardType ? { keyboardType } : {})} />
      )}
      {description ? <Description>{description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}
