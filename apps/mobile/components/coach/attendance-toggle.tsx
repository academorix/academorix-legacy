import type { AttendanceStatus } from "@academorix/domain";
import { useThemeColor } from "heroui-native";
import { ToggleButton, ToggleButtonGroup } from "heroui-native-pro";

import { ATTENDANCE } from "@/components/status";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

import { ATTENDANCE_ORDER, pickAttendance } from "./attendance-pick";

const SELECTED_TEXT: Record<AttendanceStatus, string> = {
  present: "text-success-foreground",
  late: "text-warning-foreground",
  absent: "text-danger-foreground",
  excused: "text-foreground",
};

/**
 * P / L / A / E toggle on HeroUI Pro `ToggleButtonGroup` (single, detached, never empty).
 * The letter + accessibility label carry the meaning, not the colour.
 */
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
  const [success, warning, danger, tertiary] = useThemeColor([
    "success",
    "warning",
    "danger",
    "surface-tertiary",
  ]);
  const fill: Record<AttendanceStatus, string> = {
    present: success,
    late: warning,
    absent: danger,
    excused: tertiary,
  };
  return (
    <ToggleButtonGroup
      selectionMode="single"
      disallowEmptySelection
      isDetached
      size="sm"
      isDisabled={disabled}
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const next = pickAttendance(keys, value);
        if (!next) return;
        void Haptics.selectionAsync();
        onChange(next);
      }}
      accessibilityRole="radiogroup"
      accessibilityLabel={t("mobile.coach.attendanceFor", { name: athleteName })}
      className="gap-1 rounded-lg bg-surface-secondary p-1"
    >
      {ATTENDANCE_ORDER.map((s) => {
        const on = s === value;
        return (
          <ToggleButton
            key={s}
            id={s}
            isIconOnly
            variant="ghost"
            selectedColor={fill[s]}
            hitSlop={2}
            accessibilityRole="radio"
            accessibilityLabel={t(ATTENDANCE[s].labelKey)}
            accessibilityState={{ selected: on, checked: on, disabled: !!disabled }}
            className="size-9 rounded-lg"
          >
            <ToggleButton.Label
              className={`font-body-bold text-sm ${on ? SELECTED_TEXT[s] : "text-muted"}`}
            >
              {t(ATTENDANCE[s].shortKey)}
            </ToggleButton.Label>
          </ToggleButton>
        );
      })}
    </ToggleButtonGroup>
  );
}
