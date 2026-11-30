import type { MapEventView } from "@academorix/api";
import {
  eventMapTransform,
  markingPath,
  surface as surfaceOf,
  type EventMapConfig,
  type Point,
} from "@academorix/domain";
import { useState } from "react";
import { Button } from "heroui-native";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from "react-native-svg";

import { mapMargin, tapToEventPoint, zoneCentre } from "@/src/functions/event-tagging.function";

import { EVENT_PAINT, GROUND_PAINT, RUNOFF } from "./palette";

/**
 * The shot & event map in metres, target end at the top (ACA-315) — the native twin of the
 * console's EventMapSvg. With `onTap`, a tap marks where it happened (first of two taps). A
 * screen reader can't aim a tap, so the map also offers one accessibility action per zone, and a
 * "Pick a zone" row of buttons sets the point to the zone's centre (the sport's own zones).
 */
export function EventMapView({
  config,
  events,
  pending,
  label,
  hint,
  pickZoneLabel,
  zoneActionLabel,
  onTap,
}: {
  config: EventMapConfig;
  events: readonly MapEventView[];
  pending: Point | null;
  label: string;
  /** Read after the label when tapping is on ("tap where it happened"). */
  hint?: string;
  /** The heading of the zone buttons ("Pick a zone"); no buttons without it. */
  pickZoneLabel?: string;
  /** The words of one zone's accessibility action ("Mark in Paint"). */
  zoneActionLabel?: (zone: string) => string;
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

  // Zones the map can point at (each has a centre inside it), for screen-reader tagging.
  const zones = onTap
    ? config.zones.flatMap((z) => {
        const at = zoneCentre(config, z.key);
        return at ? [{ key: z.key, label: z.label, at }] : [];
      })
    : [];

  const map = (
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
          accessibilityActions={zones.map((z) => ({
            name: `zone:${z.key}`,
            label: zoneActionLabel ? zoneActionLabel(z.label) : z.label,
          }))}
          onAccessibilityAction={(e) => {
            const z = zones.find((x) => `zone:${x.key}` === e.nativeEvent.actionName);
            if (z) onTap?.(z.at);
          }}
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

  if (!onTap || !pickZoneLabel || !zones.length) return map;
  return (
    <View className="gap-3">
      {map}
      <View className="gap-2">
        <Text
          accessibilityRole="header"
          className="px-1 font-body-semibold text-sm text-foreground"
        >
          {pickZoneLabel}
        </Text>
        <View className="flex-row flex-wrap gap-2 px-1">
          {zones.map((z) => (
            <Button
              key={z.key}
              size="sm"
              variant="secondary"
              className="min-h-11"
              accessibilityLabel={zoneActionLabel ? zoneActionLabel(z.label) : z.label}
              onPress={() => onTap(z.at)}
            >
              <Button.Label>{z.label}</Button.Label>
            </Button>
          ))}
        </View>
      </View>
    </View>
  );
}
