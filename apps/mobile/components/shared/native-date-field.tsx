import type { NativeFieldSlotProps } from "@academorix/forms/native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Button, Description, FieldError, Label, TextField, useThemeColor } from "heroui-native";
import { CalendarPlus, X } from "lucide-react-native";
import { useState } from "react";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import { useUniwind } from "uniwind";

import { GoalDateField } from "@/components/goals/goal-date-field";
import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";

/*
 * The forms `date` slot for `date` / `datetime` fields. Values stay what the form definitions
 * validate — "YYYY-MM-DD" for a date, an ISO string for a date-time — built from the picked
 * LOCAL calendar day (never `toISOString()` on a date, which can shift a day).
 * A date uses the HeroUI Pro calendar (`GoalDateField`, row 4.34 D) on both platforms, in the app
 * theme. A date-time keeps the native picker: iOS opens the inline calendar in a sheet, Android
 * the system dialogs. An optional field starts empty with "Add date" and can be cleared.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const toIsoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function parse(value: unknown, withTime: boolean): Date | null {
  if (typeof value !== "string" || !value) return null;
  if (!withTime && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    return new Date(y, m - 1, d, 12);
  }
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t);
}

export function NativeDateField({
  field: f,
  value,
  error,
  onChange,
  onBlur,
}: NativeFieldSlotProps) {
  const { locale, t } = useI18n();
  const accent = useThemeColor("accent");
  // The compact picker follows the app theme, not the system one (Night is the app default).
  const { theme } = useUniwind();
  const [open, setOpen] = useState(false);
  const withTime = f.kind === "datetime";
  const date = parse(value, withTime);
  const emit = (d: Date) => {
    onChange(withTime ? d.toISOString() : toIsoDay(d));
    onBlur();
  };
  const shown = date
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        ...(withTime ? { timeStyle: "short" as const } : {}),
      }).format(date)
    : null;

  const openAndroid = () =>
    DateTimePickerAndroid.open({
      value: date ?? new Date(),
      mode: "date",
      onValueChange: (_e, d) => {
        if (!withTime) return emit(d);
        DateTimePickerAndroid.open({ value: d, mode: "time", onValueChange: (_t, dt) => emit(dt) });
      },
    });

  return (
    <TextField isInvalid={Boolean(error)} isRequired={f.required}>
      {/* A picked date's Pro field carries its own label. */}
      {withTime || date === null ? <Label>{f.label}</Label> : null}
      <View className="min-h-12 flex-row items-end gap-2">
        {date === null ? (
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              // A date starts on today, then the Pro calendar trigger takes over.
              if (!withTime) return emit(new Date());
              if (Platform.OS === "android") return openAndroid();
              emit(new Date());
              setOpen(true);
            }}
            accessibilityLabel={t("mobile.dateField.addA11y", { label: f.label })}
          >
            <Icon as={CalendarPlus} size={16} />
            <Button.Label className="font-body-semibold">{t("mobile.dateField.add")}</Button.Label>
          </Button>
        ) : !withTime ? (
          <View className="flex-1">
            <GoalDateField
              label={f.label}
              value={toIsoDay(date)}
              onChange={(day) => {
                onChange(day);
                onBlur();
              }}
            />
          </View>
        ) : (
          <Pressable
            onPress={() => (Platform.OS === "android" ? openAndroid() : setOpen((o) => !o))}
            accessibilityRole="button"
            accessibilityLabel={t("mobile.dateField.changeA11y", {
              label: f.label,
              value: shown ?? "",
            })}
            className="rounded-md border border-border bg-surface px-3 py-2.5"
          >
            <Text className="font-body-semibold text-base text-foreground">{shown}</Text>
          </Pressable>
        )}
        {date !== null && !f.required ? (
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            onPress={() => {
              onChange("");
              onBlur();
            }}
            accessibilityLabel={t("mobile.dateField.clearA11y", { label: f.label })}
          >
            <Icon as={X} size={16} color="muted" />
          </Button>
        ) : null}
      </View>
      {Platform.OS === "ios" && withTime && date ? (
        // A sheet, so the calendar has full width even when two dates sit side by side.
        <Modal
          visible={open}
          transparent
          animationType="slide"
          onRequestClose={() => setOpen(false)}
        >
          <Pressable
            className="flex-1 bg-black/50"
            onPress={() => setOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={t("mobile.ui.close")}
          />
          <View className="gap-2 rounded-t-xl bg-surface px-4 pb-10 pt-3">
            <View className="flex-row items-center justify-between">
              <Text className="font-body-semibold text-base text-foreground">{f.label}</Text>
              <Button
                variant="ghost"
                size="sm"
                onPress={() => setOpen(false)}
                accessibilityLabel={t("mobile.dateField.done")}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.dateField.done")}
                </Button.Label>
              </Button>
            </View>
            <DateTimePicker
              value={date}
              mode={withTime ? "datetime" : "date"}
              display="inline"
              locale={locale}
              accentColor={accent}
              themeVariant={theme === "dark" ? "dark" : "light"}
              onValueChange={(_e, d) => emit(d)}
            />
          </View>
        </Modal>
      ) : null}
      {f.description ? <Description>{f.description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}
