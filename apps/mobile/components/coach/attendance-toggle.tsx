import type { AttendanceStatus } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Pressable, Text, View } from "react-native";

import { ATTENDANCE } from "@/components/status";
import { useI18n } from "@/lib/i18n";

const ORDER: readonly AttendanceStatus[] = ["present", "late", "absent", "excused"];

const SELECTED: Record<AttendanceStatus, string> = {
  present: "bg-success",
  late: "bg-warning",
  absent: "bg-danger",
  excused: "bg-surface-tertiary",
};
const SELECTED_TEXT: Record<AttendanceStatus, string> = {
  present: "text-success-foreground",
  late: "text-warning-foreground",
  absent: "text-danger-foreground",
  excused: "text-foreground",
};

/** P / L / A / E segmented toggle. The letter + accessibility label carry the meaning, not the colour. */
export function AttendanceToggle({
  value,
  onChange,
  disabled,
  athleteName,
}: {
  value: AttendanceStatus;
  onChange: (s: AttendanceStatus) => void;
  disabled?: boolean;
  athleteName: string;
}) {
  const { t } = useI18n();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t("mobile.coach.attendanceFor", { name: athleteName })}
      className="flex-row gap-1 rounded-lg bg-surface-secondary p-1"
    >
      {ORDER.map((s) => {
        const on = s === value;
        return (
          <Pressable
            key={s}
            accessibilityRole="radio"
            accessibilityLabel={t(ATTENDANCE[s].labelKey)}
            accessibilityState={{ selected: on, disabled: !!disabled }}
            disabled={disabled}
            hitSlop={2}
            onPress={() => {
              if (on) return;
              void Haptics.selectionAsync();
              onChange(s);
            }}
            className={`size-9 items-center justify-center rounded-lg ${on ? SELECTED[s] : ""} ${
              disabled && !on ? "opacity-40" : ""
            }`}
          >
            <Text className={`font-body-bold text-sm ${on ? SELECTED_TEXT[s] : "text-muted"}`}>
              {t(ATTENDANCE[s].shortKey)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
