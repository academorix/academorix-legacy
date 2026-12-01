import { currencyExponent } from "@academorix/domain";
import { Description, FieldError, Input, Label, Switch, TextArea, TextField } from "heroui-native";
import type { ComponentType, ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import type { FieldDef } from "../core/fields";

const LTR_VALUE = { writingDirection: "ltr" } as const;

/** A value a native control edits. Money is integer minor units; a file is a storage ref. */
export type NativeFieldValue = string | number | boolean | readonly string[] | null;

export interface NativeChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
}

export interface NativeFieldSlotProps {
  field: FieldDef;
  value: NativeFieldValue;
  error?: string;
  onChange: (v: NativeFieldValue) => void;
  onBlur: () => void;
}

/**
 * App-supplied pieces: the app's chip (its haptics and look), a selection feedback hook
 * (expo-haptics lives in the app, not here), and renderers for a date picker / scope picker /
 * uploader. Without a `date` slot, dates are typed as YYYY-MM-DD.
 */
export interface NativeFieldSlots {
  Chip?: ComponentType<NativeChipProps>;
  onSelectionFeedback?: () => void;
  /** Native date / date-time picker for `date` and `datetime` fields (value stays an ISO string). */
  date?: (props: NativeFieldSlotProps) => ReactNode;
  scope?: (props: NativeFieldSlotProps) => ReactNode;
  fileRef?: (props: NativeFieldSlotProps) => ReactNode;
  /**
   * Draws a field's label or description where the words show (the app marks one shown in the
   * approved English with its language, ACA-3020). Accessible names keep the plain string.
   */
  text?: (text: string, part: "label" | "description") => ReactNode;
}

/** A plain selectable chip; selection is announced, not only coloured. */
function DefaultChip({ label, selected, onPress }: NativeChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      className={`rounded-full border px-3.5 py-2 active:opacity-70 ${selected ? "border-foreground bg-foreground" : "border-border bg-surface"}`}
    >
      <Text
        className={`font-body-semibold text-sm ${selected ? "text-background" : "text-foreground"}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const KEYBOARD = {
  email: "email-address",
  phone: "phone-pad",
  date: "numbers-and-punctuation",
  datetime: "numbers-and-punctuation",
  number: "number-pad",
  money: "decimal-pad",
} as const;

export interface NativeFieldControlProps {
  field: FieldDef;
  value: NativeFieldValue;
  error?: string;
  onChange: (v: NativeFieldValue) => void;
  onBlur: () => void;
  slots?: NativeFieldSlots;
  className?: string;
}

/**
 * One coded field, rendered with HeroUI Native + Uniwind. Controlled: the caller owns value,
 * error and blur (a react-hook-form Controller via `NativeFormField`, or screen state).
 * Dates use the app's `date` slot (a native picker) or are typed as YYYY-MM-DD; select /
 * multiselect are chip groups.
 */
export function NativeFieldControl({
  field: f,
  value,
  error,
  onChange,
  onBlur,
  slots,
  className,
}: NativeFieldControlProps) {
  const invalid = Boolean(error);
  const show = (s: string, part: "label" | "description"): ReactNode =>
    slots?.text ? slots.text(s, part) : s;
  const help = f.description ? (
    <Description>{show(f.description, "description")}</Description>
  ) : null;
  const err = error ? <FieldError>{error}</FieldError> : null;
  const Chip = slots?.Chip ?? DefaultChip;

  if ((f.kind === "date" || f.kind === "datetime") && slots?.date)
    return <>{slots.date({ field: f, value, error, onChange, onBlur })}</>;

  switch (f.kind) {
    case "text":
    case "email":
    case "phone":
    case "date":
    case "datetime":
      return (
        <TextField className={className} isInvalid={invalid} isRequired={f.required}>
          <Label>{show(f.label, "label")}</Label>
          <Input
            value={typeof value === "string" ? value : ""}
            onChangeText={onChange}
            onBlur={onBlur}
            placeholder={f.placeholder ?? (f.kind === "date" ? "YYYY-MM-DD" : undefined)}
            autoCapitalize={f.autoCapitalize ?? (f.kind === "text" ? "sentences" : "none")}
            keyboardType={f.kind === "text" ? "default" : KEYBOARD[f.kind]}
            maxLength={f.maxLength ?? (f.kind === "date" ? 10 : undefined)}
            accessibilityLabel={f.hideLabel ? f.label : undefined}
            // Emails, phone numbers and ISO dates are left-to-right content: in Arabic the value
            // is typed and read LTR (digit groups in order) while the label stays RTL.
            style={f.kind === "text" ? undefined : LTR_VALUE}
          />
          {help}
          {err}
        </TextField>
      );
    case "textarea":
      return (
        <TextField className={className} isInvalid={invalid} isRequired={f.required}>
          <Label>{show(f.label, "label")}</Label>
          <TextArea
            value={typeof value === "string" ? value : ""}
            onChangeText={onChange}
            onBlur={onBlur}
            placeholder={f.placeholder}
            maxLength={f.maxLength}
          />
          {help}
          {err}
        </TextField>
      );
    case "number":
    case "money": {
      const exp = f.kind === "money" ? currencyExponent(f.currency) : 0;
      const shown = typeof value === "number" ? String(value / 10 ** exp) : "";
      return (
        <TextField className={className} isInvalid={invalid} isRequired={f.required}>
          <Label>{show(f.label, "label")}</Label>
          <Input
            value={shown}
            onChangeText={(t) => {
              const n = Number(t.replace(/[^\d.]/g, ""));
              // Money is stored as integer minor units — never a float.
              onChange(t.trim() === "" || Number.isNaN(n) ? null : Math.round(n * 10 ** exp));
            }}
            onBlur={onBlur}
            placeholder={f.placeholder}
            keyboardType={KEYBOARD[f.kind]}
          />
          {help}
          {err}
        </TextField>
      );
    }
    case "switch":
      return (
        <View className={className}>
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="font-body-semibold text-sm text-foreground">
                {show(f.label, "label")}
              </Text>
              {f.description ? (
                <Text className="font-body text-xs text-muted">
                  {show(f.description, "description")}
                </Text>
              ) : null}
            </View>
            <Switch
              isSelected={value === true}
              onSelectedChange={(v) => {
                slots?.onSelectionFeedback?.();
                onChange(v);
              }}
              accessibilityLabel={f.label}
            />
          </View>
          {err ? <TextField isInvalid>{err}</TextField> : null}
        </View>
      );
    case "select":
    case "multiselect": {
      const multi = f.kind === "multiselect";
      const selected = multi ? (Array.isArray(value) ? value : []) : [];
      const toggle = (id: string) => {
        if (!multi) return onChange(id);
        onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
      };
      return (
        <View className={className ?? "gap-2"}>
          {f.hideLabel ? null : (
            <Text className="font-body-semibold text-sm text-foreground">
              {show(f.label, "label")}
            </Text>
          )}
          <View
            className="flex-row flex-wrap gap-2"
            accessibilityRole={multi ? undefined : "radiogroup"}
            accessibilityLabel={f.hideLabel || multi ? f.label : undefined}
          >
            {f.options.map((o) => (
              <Chip
                key={o.id}
                label={o.label}
                selected={multi ? selected.includes(o.id) : value === o.id}
                onPress={() => toggle(o.id)}
              />
            ))}
          </View>
          {err ? <TextField isInvalid>{err}</TextField> : null}
        </View>
      );
    }
    case "scope":
      if (slots?.scope) return <>{slots.scope({ field: f, value, error, onChange, onBlur })}</>;
      return (
        <View className={className ?? "gap-2"}>
          <Text className="font-body-semibold text-sm text-foreground">
            {show(f.label, "label")}
          </Text>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
            {(f.options ?? []).map((o) => (
              <Chip
                key={o.id}
                label={o.label}
                selected={value === o.id}
                onPress={() => onChange(o.id)}
              />
            ))}
          </View>
          {err ? <TextField isInvalid>{err}</TextField> : null}
        </View>
      );
    case "file-ref":
      if (slots?.fileRef) return <>{slots.fileRef({ field: f, value, error, onChange, onBlur })}</>;
      return (
        <View className={className ?? "gap-1"}>
          <Text className="font-body-semibold text-sm text-foreground">
            {show(f.label, "label")}
          </Text>
          <Text className="font-body text-xs text-muted">
            {typeof value === "string" && value ? "A file is on file." : "No file yet."}
          </Text>
          {err ? <TextField isInvalid>{err}</TextField> : null}
        </View>
      );
  }
}
