import type { MapEventView } from "@academorix/api";
import {
  eventMapTransform,
  markingPath,
  surface as surfaceOf,
  type EventMapConfig,
  type Point,
} from "@academorix/domain";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from "react-native-svg";

import { mapMargin, tapToEventPoint } from "@/lib/event-tagging";

import { EVENT_PAINT, GROUND_PAINT, RUNOFF } from "./palette";

/**
 * The shot & event map in metres, target end at the top (ACA-315) — the native twin of the
 * console's EventMapSvg. With `onTap`, a tap marks where it happened (first of two taps).
 */
export function EventMapView({
  config,
  events,
  pending,
  label,
  hint,
  onTap,
}: {
  config: EventMapConfig;
  events: readonly MapEventView[];
  pending: Point | null;
  label: string;
  /** Read after the label when tapping is on ("tap where it happened"). */
  hint?: string;
  onTap?: (p: Point) => void;
}) {
  const [width, setWidth] = useState(0);
  const s = surfaceOf(config.surface);
  const paint = GROUND_PAINT[s.ground];
  const { w, d } = config.area;
  const m = mapMargin(config);
  const r = Math.max(w, d) * 0.012;
  const vw = w + 2 * m;
  const vh = d + 2 * m;

  const svg = (
    <Svg width="100%" height="100%" viewBox={`${-m} ${-m} ${vw} ${vh}`}>
      <Defs>
        <ClipPath id="area">
          <Rect height={d} width={w} x={0} y={0} />
        </ClipPath>
      </Defs>
      <Rect fill={RUNOFF[s.ground]} height={vh} width={vw} x={-m} y={-m} />
      <G clipPath="url(#area)">
        <Rect fill={paint.fill} height={d} width={w} x={0} y={0} />
        <G transform={`matrix(${eventMapTransform(config).join(" ")})`}>
          {s.markings.map((mk, i) => (
            <Path
              key={i}
              d={markingPath(mk)}
              fill={"fill" in mk && mk.fill ? paint.line : "none"}
              stroke={paint.line}
              strokeDasharray={mk.dashed ? "0.6 0.5" : undefined}
              strokeWidth={0.12}
            />
          ))}
        </G>
      </G>
      {events.map((e) => (
        <Circle
          key={e.id}
          cx={e.from.x * w}
          cy={e.from.y * d}
          fill={e.result === "success" ? EVENT_PAINT.success : "none"}
          r={r}
          stroke={e.result === "success" ? EVENT_PAINT.outline : EVENT_PAINT.fail}
          strokeWidth={r * 0.35}
        />
      ))}
      {pending ? (
        <Circle
          cx={pending.x * w}
          cy={pending.y * d}
          fill="none"
          r={r * 1.8}
          stroke={EVENT_PAINT.marker}
          strokeDasharray={`${r * 0.6} ${r * 0.4}`}
          strokeWidth={r * 0.4}
        />
      ) : null}
    </Svg>
  );

  return (
    <View
      style={{ aspectRatio: vw / vh }}
      className="w-full overflow-hidden rounded-md"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {onTap ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={hint}
          className="flex-1"
          onPress={(e) =>
            width > 0 &&
            onTap(tapToEventPoint(config, width, e.nativeEvent.locationX, e.nativeEvent.locationY))
          }
        >
          {svg}
        </Pressable>
      ) : (
        <View accessible accessibilityRole="image" accessibilityLabel={label} className="flex-1">
          {svg}
        </View>
      )}
    </View>
  );
}
