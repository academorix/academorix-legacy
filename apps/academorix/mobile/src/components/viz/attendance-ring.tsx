import { ProgressCircle } from "heroui-native-pro";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";

import { BigNum, DataNum } from "@/src/components/ui/typography";
import { useT } from "@/src/components/i18n/i18n";

/**
 * Attendance as a ring (HeroUI Pro `ProgressCircle`): a `mark` arc over a neutral track, the
 * whole percent in the middle. The number carries the meaning; the arc only shows it.
 * `rate` is a whole percent 0–100 or null when nothing is recorded yet. With `numbersHidden`
 * (a junior whose academy hides figures) the ring keeps its shape but prints no number and
 * gives the screen reader no value.
 */
export function AttendanceRing({
  rate,
  size = 72,
  label,
  numbersHidden = false,
}: {
  rate: number | null;
  size?: number;
  /** Already translated; defaults to "Attendance". */
  label?: string;
  numbersHidden?: boolean;
}) {
  const t = useT();
  const mark = useCSSVariable("--color-mark");
  const name = label ?? t("mobile.viz.attendance");
  const pct = rate === null ? null : Math.max(0, Math.min(100, Math.round(rate)));
  const big = size >= 64;
  const Num = big ? BigNum : DataNum;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={
        pct === null || numbersHidden
          ? t("mobile.viz.attendanceNone", { label: name })
          : t("mobile.viz.attendanceValue", { label: name, pct })
      }
      accessibilityValue={
        pct === null || numbersHidden ? undefined : { min: 0, max: 100, now: pct }
      }
      style={{ width: size, height: size }}
      className="items-center justify-center"
    >
      <ProgressCircle
        value={pct ?? 0}
        size={size}
        animation="disable-all"
        style={{ position: "absolute" }}
      >
        <ProgressCircle.Indicator
          // The indicator's stroke is in its 36-unit viewBox, not px: 3.4 ≈ the old size/11 ring.
          strokeWidth={3.4}
          // Brand: the fill is the `mark` role; nothing recorded → track only, no dot at 0.
          fillColor={!pct ? "transparent" : typeof mark === "string" ? mark : undefined}
        />
      </ProgressCircle>
      {numbersHidden ? null : (
        <Num className={big ? "text-2xl" : "text-sm"}>{pct === null ? "—" : `${pct}%`}</Num>
      )}
    </View>
  );
}
