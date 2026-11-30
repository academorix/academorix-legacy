import type { AttendanceStatus } from "@academorix/domain";
import { Check, Clock, Minus, X, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { ATTENDANCE } from "@/src/components/status/status";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

import { afterTilePress, afterToggle, isHere } from "./register-status";

/** The glyph beside each mark's word, so the mark is never colour alone. */
export const ATTENDANCE_ICON: Record<AttendanceStatus, LucideIcon> = {
  present: Check,
  late: Clock,
  absent: X,
  excused: Minus,
};

/**
 * One athlete on the register: a tile that is a switch. Switched on = here (present, or late once
 * marked so); a tap flips between present and absent. The mark is written as a word with an icon
 * on the end side, never colour alone. Under the row, two small toggles mark a late arrival or an
 * excused absence (pressing the one that is on returns the athlete to present). The tile sends
 * exactly the marks the register always sent: `onChange` gets one `AttendanceStatus`.
 *
 * `onChange` is left out for a register that can no longer change (confirmed, cancelled): the tile
 * is then a plain row with the word.
 */
export function RegisterTile({
  id,
  name,
  jersey,
  sportKey,
  athlete,
  value,
  onChange,
}: {
  id: string;
  name: string;
  jersey: number | null | undefined;
  sportKey: string;
  athlete: { firstName: string; lastName: string; photoUrl: string | null } | undefined;
  value: AttendanceStatus;
  onChange?: (next: AttendanceStatus) => void;
}) {
  const { t } = useI18n();
  const word = t(ATTENDANCE[value].labelKey);
  const here = isHere(value);
  const set = (next: AttendanceStatus) => {
    // A read-only register ignores the press: no change, so no haptic either.
    if (!onChange) return;
    void Haptics.selectionAsync();
    onChange(next);
  };
  const toggleOf = (target: "late" | "excused") => () => set(afterToggle(value, target));
  const face = (
    <Face
      kind="athlete"
      size="sm"
      firstName={athlete?.firstName ?? "?"}
      lastName={athlete?.lastName ?? ""}
      photoUrl={athlete?.photoUrl}
      seed={id}
      sportKey={sportKey}
    />
  );
  return (
    <StripeRow
      testID={`attendance.row.${id}`}
      programme={programmeOf(sportKey)}
      title={name}
      {...(jersey != null ? { subtitle: `#${jersey}` } : {})}
      leading={face}
      trailing={<Pill label={word} tone={ATTENDANCE[value].tone} icon={ATTENDANCE_ICON[value]} />}
      {...(onChange
        ? {
            onPress: () => set(afterTilePress(value)),
            accessibilityLabel: t("mobile.coach.register.tileA11y", { name, status: word }),
            accessibilityHint: t("mobile.coach.register.tileHint"),
            pressableProps: {
              accessibilityRole: "switch" as const,
              accessibilityState: { checked: here },
              accessibilityActions: [
                { name: "activate" as const },
                { name: "late", label: t("mobile.coach.register.markLateShort") },
                { name: "excused", label: t("mobile.coach.register.markExcusedShort") },
              ],
              onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
                if (e.nativeEvent.actionName === "late") toggleOf("late")();
                else if (e.nativeEvent.actionName === "excused") toggleOf("excused")();
                else if (e.nativeEvent.actionName === "activate") set(afterTilePress(value));
              },
            },
            footer: (
              <View className="flex-row gap-2">
                {(["late", "excused"] as const).map((target) => {
                  const on = value === target;
                  return (
                    <PressableScale
                      key={target}
                      testID={`attendance.${target}.${id}`}
                      accessibilityRole="button"
                      accessibilityLabel={t(
                        target === "late"
                          ? "mobile.coach.register.markLate"
                          : "mobile.coach.register.markExcused",
                        { name },
                      )}
                      accessibilityState={{ selected: on }}
                      onPress={toggleOf(target)}
                      className={`min-h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-md border px-3 ${on ? "border-foreground bg-accent-soft" : "border-border"}`}
                    >
                      <Icon
                        as={ATTENDANCE_ICON[target]}
                        size={16}
                        color={on ? "foreground" : "muted"}
                      />
                      <Text
                        className={`font-body-semibold text-sm ${on ? "text-foreground" : "text-muted"}`}
                      >
                        {t(ATTENDANCE[target].labelKey)}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
            ),
          }
        : {})}
    />
  );
}
