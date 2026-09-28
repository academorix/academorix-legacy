import { useThemeColor } from "heroui-native";
import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { BigNum, DataNum } from "@/components/ui/typography";

/**
 * Attendance as a ring: a `mark` arc over a neutral track, the whole percent in the middle.
 * The number carries the meaning; the arc only shows it. `rate` is a whole percent 0–100 or
 * null when nothing is recorded yet.
 */
export function AttendanceRing({
  rate,
  size = 72,
  label = "Attendance",
}: {
  rate: number | null;
  size?: number;
  label?: string;
}) {
  const track = useThemeColor("surface-tertiary");
  const mark = useCSSVariable("--color-mark");
  const pct = rate === null ? null : Math.max(0, Math.min(100, Math.round(rate)));
  const stroke = Math.max(4, Math.round(size / 11));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const big = size >= 64;
  const Num = big ? BigNum : DataNum;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={pct === null ? `${label}: no records yet` : `${label} ${pct} percent`}
      accessibilityValue={pct === null ? undefined : { min: 0, max: 100, now: pct }}
      style={{ width: size, height: size }}
      className="items-center justify-center"
    >
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        {pct ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={typeof mark === "string" ? mark : "#B5FF56"}
            strokeWidth={stroke}
            strokeDasharray={`${(c * pct) / 100} ${c}`}
            strokeLinecap="butt"
            fill="none"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      <Num className={big ? "text-2xl" : "text-sm"}>{pct === null ? "—" : `${pct}%`}</Num>
    </View>
  );
}
