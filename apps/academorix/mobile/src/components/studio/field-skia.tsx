import { markingPath, type BoardContent, type Surface } from "@academorix/domain";
import {
  Canvas,
  DashPathEffect,
  Group,
  matchFont,
  Oval,
  Path,
  Rect,
  Skia,
  Text as SkText,
  type SkPath,
} from "@shopify/react-native-skia";
import { useEffect, useMemo } from "react";
import { Platform } from "react-native";
import { useSharedValue, withSpring } from "react-native-reanimated";

import {
  ARROW_PAINT,
  arrowHead,
  EQUIPMENT_PAINT,
  GROUND_PAINT,
  RUNOFF,
  wavyPoints,
  ZONE_PAINT,
} from "./palette";
import { RealisticPitchSkia } from "./pitch-skia";

type Arrow = BoardContent["arrows"][number];

/*
 * The board's field layer on Skia (GPU): ground, stripes, markings, zones, equipment, arrows
 * and notes, drawn in field metres under one scale transform. Arrows that appear during
 * playback draw themselves along their path on the UI thread. Tokens stay Animated views on
 * top (drag + accessibility), exactly as with the SVG renderer this replaces on native.
 */

/** Skia paint style: strokes the outline instead of filling it. */
const STROKE = "stroke" as const;

function polyPath(points: readonly number[], close = false): SkPath {
  if (points.length < 2) return Skia.Path.Make();
  const b = Skia.PathBuilder.Make();
  b.moveTo(points[0]!, points[1]!);
  for (let i = 2; i + 1 < points.length; i += 2) b.lineTo(points[i]!, points[i + 1]!);
  if (close) b.close();
  return b.detach();
}

function ArrowPath({ arrow, animate }: { arrow: Arrow; animate: boolean }) {
  const paint = ARROW_PAINT[arrow.type];
  const line = useMemo(
    () =>
      polyPath(arrow.type === "dribble" ? wavyPoints(arrow.points, 0.35, 1.2) : [...arrow.points]),
    [arrow],
  );
  const head = useMemo(() => polyPath(arrowHead(arrow.points, 0.9), true), [arrow]);
  const end = useSharedValue(animate ? 0 : 1);
  const headOpacity = useSharedValue(animate ? 0 : 1);
  useEffect(() => {
    if (!animate) return;
    end.value = withSpring(1, { damping: 22, stiffness: 120, overshootClamping: true });
    headOpacity.value = withSpring(1, { damping: 26, stiffness: 140, overshootClamping: true });
  }, [animate, end, headOpacity]);

  return (
    <Group>
      <Path
        path={line}
        color={paint.color}
        style={STROKE}
        strokeWidth={paint.width}
        strokeCap="round"
        strokeJoin="round"
        end={end}
      >
        {paint.dash ? <DashPathEffect intervals={paint.dash} /> : null}
      </Path>
      <Path path={head} color={paint.color} opacity={headOpacity} />
    </Group>
  );
}

export function FieldSkia({
  content,
  surface: s,
  width,
  height,
  hidden,
  arrows,
  radius: r,
  animateArrows,
  realistic = false,
}: {
  content: BoardContent;
  surface: Surface;
  width: number;
  height: number;
  hidden: ReadonlySet<string>;
  arrows: readonly Arrow[];
  radius: number;
  animateArrows: boolean;
  /** Coach Studio v2 (`studio.layout.v2`): the realistic pitch from the shared geometry. */
  realistic?: boolean;
}) {
  const vb = s.viewBox;
  const scale = width / vb.w;
  const paint = GROUND_PAINT[s.ground];
  const stripes = 10;
  const markings = useMemo(
    () =>
      s.markings.map((m) => ({
        path: Skia.Path.MakeFromSVGString(markingPath(m)) ?? Skia.Path.Make(),
        fill: "fill" in m && !!m.fill,
        dashed: !!m.dashed,
      })),
    [s],
  );
  const font = useMemo(
    () =>
      matchFont({
        fontFamily: Platform.select({ ios: "Helvetica Neue", default: "sans-serif" }),
        fontSize: r * 0.8,
        fontWeight: "600",
      }),
    [r],
  );

  return (
    <Canvas style={{ width, height }} pointerEvents="none">
      <Group transform={[{ scale }, { translateX: -vb.x }, { translateY: -vb.y }]}>
        {realistic ? (
          <RealisticPitchSkia surfaceId={content.surfaceId} />
        ) : (
          <Group>
            <Rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} color={RUNOFF[s.ground]} />
            <Rect
              x={s.field.x}
              y={s.field.y}
              width={s.field.w}
              height={s.field.h}
              color={paint.fill}
            />
            {s.ground === "grass"
              ? Array.from({ length: stripes }, (_, i) =>
                  i % 2 ? (
                    <Rect
                      key={i}
                      x={s.field.x + (i * s.field.w) / stripes}
                      y={s.field.y}
                      width={s.field.w / stripes}
                      height={s.field.h}
                      color={paint.stripe}
                    />
                  ) : null,
                )
              : null}
            {markings.map((m, i) =>
              m.fill ? (
                <Path key={i} path={m.path} color={paint.line} />
              ) : (
                <Path key={i} path={m.path} color={paint.line} style={STROKE} strokeWidth={0.12}>
                  {m.dashed ? <DashPathEffect intervals={[0.6, 0.5]} /> : null}
                </Path>
              ),
            )}
          </Group>
        )}
        {content.zones
          .filter((z) => !hidden.has(z.layerId))
          .map((z) => {
            const Shape = z.shape === "rect" ? Rect : Oval;
            return (
              <Group key={z.id}>
                <Shape
                  x={z.x}
                  y={z.y}
                  width={z.w}
                  height={z.h}
                  color={ZONE_PAINT[z.tone]}
                  opacity={0.25}
                />
                <Shape
                  x={z.x}
                  y={z.y}
                  width={z.w}
                  height={z.h}
                  color={ZONE_PAINT[z.tone]}
                  style={STROKE}
                  strokeWidth={0.12}
                />
              </Group>
            );
          })}
        {content.equipment
          .filter((e) => !hidden.has(e.layerId))
          .map((e) => (
            <Group
              key={e.id}
              origin={{ x: e.x, y: e.y }}
              transform={[{ rotate: ((e.rotation ?? 0) * Math.PI) / 180 }]}
            >
              {e.kind === "goal" || e.kind === "mini_goal" ? (
                <Rect
                  x={e.x - 0.4}
                  y={e.y - (e.kind === "goal" ? 1.5 : 0.8)}
                  width={0.8}
                  height={e.kind === "goal" ? 3 : 1.6}
                  color={EQUIPMENT_PAINT[e.kind]}
                  style={STROKE}
                  strokeWidth={0.2}
                />
              ) : (
                <Group>
                  <Path
                    path={polyPath(
                      [
                        e.x,
                        e.y - r * 0.6,
                        e.x + r * 0.5,
                        e.y + r * 0.4,
                        e.x - r * 0.5,
                        e.y + r * 0.4,
                      ],
                      true,
                    )}
                    color={EQUIPMENT_PAINT[e.kind]}
                  />
                </Group>
              )}
            </Group>
          ))}
        {arrows.map((a) => (
          <ArrowPath key={a.id} arrow={a} animate={animateArrows} />
        ))}
        {content.notes
          .filter((n) => !hidden.has(n.layerId))
          .map((n) => (
            <SkText key={n.id} x={n.x} y={n.y} text={n.text} font={font} color="#ffffff" />
          ))}
      </Group>
    </Canvas>
  );
}
