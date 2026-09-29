import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useThemeColor } from "heroui-native";
import { CalendarDays } from "lucide-react-native";
import { useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useUniwind } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";

import { isoDay, todayIso } from "./labels";

/**
 * A date (YYYY-MM-DD) for the goal sheets: the chosen day as a button, and on iOS the inline
 * calendar opens right under it — no second modal on top of a sheet. Android uses the system
 * dialog. The value is built from the picked local calendar day, never `toISOString()`.
 */
export function GoalDateField({
  label,
  value,
  onChange,
  minimumDate,
  maximumDate,
}: {
  label: string;
  value: string;
  onChange: (isoDate: string) => void;
  minimumDate?: string;
  maximumDate?: string;
}) {
  const { t, format, locale } = useI18n();
  const accent = useThemeColor("accent");
  const { theme } = useUniwind();
  const [open, setOpen] = useState(false);
  const date = isoDay(value);
  const shown = format.date(date, "medium");
  const min = minimumDate ? isoDay(minimumDate) : undefined;
  const max = maximumDate ? isoDay(maximumDate) : undefined;

  const press = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: date,
        mode: "date",
        minimumDate: min,
        maximumDate: max,
        onValueChange: (_e, d) => onChange(todayIso(d)),
      });
      return;
    }
    setOpen((o) => !o);
  };

  return (
    <View className="gap-2">
      <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
      <Pressable
        onPress={press}
        accessibilityRole="button"
        accessibilityLabel={t("mobile.goals.form.dateA11y", { label, date: shown })}
        accessibilityState={{ expanded: open }}
        className="flex-row items-center gap-2 self-start rounded-md border border-border bg-surface px-3 py-2.5"
      >
        <Icon as={CalendarDays} size={16} color="muted" />
        <Text className="font-body-semibold text-base text-foreground">{shown}</Text>
      </Pressable>
      {Platform.OS === "ios" && open ? (
        <DateTimePicker
          value={date}
          mode="date"
          display="inline"
          locale={locale}
          accentColor={accent}
          themeVariant={theme === "dark" ? "dark" : "light"}
          minimumDate={min}
          maximumDate={max}
          onValueChange={(_e, d) => onChange(todayIso(d))}
        />
      ) : null}
    </View>
  );
}
