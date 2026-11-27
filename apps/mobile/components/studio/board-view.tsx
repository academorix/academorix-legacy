import type { StudioPlayer } from "@academorix/api";
import {
  keyframeTimes,
  markingPath,
  resolveKeyframes,
  surface as surfaceOf,
  totalDuration,
  visibleArrows,
  type BoardContent,
  type BoardToken,
} from "@academorix/domain";
import { useEffect, useMemo, useState } from "react";
import { Platform, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Ellipse, G, Path, Polygon, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { FieldSkia } from "./field-skia";
import {
  ARROW_PAINT,
  arrowHead,
  EQUIPMENT_PAINT,
  GROUND_PAINT,
  RUNOFF,
  STATUS_PAINT,
  TOKEN_PAINT,
  tokenRadius,
  wavyPoints,
  ZONE_PAINT,
  AI_CURSOR_PAINT,
} from "./palette";

/** Eased sample of a keyframe track at time t (runs on the UI thread). */
function sample(t: number, times: readonly number[], vals: readonly number[]): number {
  "worklet";
  const n = times.length;
  if (n < 2 || t <= 0) return vals[0] ?? 0;
  if (t >= times[n - 1]!) return vals[n - 1] ?? 0;
  let i = 0;
  while (i < n - 2 && times[i + 1]! <= t) i++;
  const span = times[i + 1]! - times[i]!;
  const p = span > 0 ? (t - times[i]!) / span : 1;
  const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  return vals[i]! + (vals[i + 1]! - vals[i]!) * e;
}

const initials = (label: string) =>
  label
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();

function resetOffset(dx: SharedValue<number>, dy: SharedValue<number>) {
  dx.value = 0;
  dy.value = 0;
}

function tokenPan({
  token,
  scale,
  editable,
  onMove,
  dx,
  dy,
}: {
  token: BoardToken;
  scale: number;
  editable: boolean;
  onMove?: (id: string, x: number, y: number) => void;
  dx: SharedValue<number>;
  dy: SharedValue<number>;
}) {
  return Gesture.Pan()
    .enabled(editable && !!onMove)
    .minDistance(2)
    .onChange((e) => {
      dx.value += e.changeX;
      dy.value += e.changeY;
    })
    .onEnd(() => {
      if (onMove)
        scheduleOnRN(onMove, token.id, token.x + dx.value / scale, token.y + dy.value / scale);
    });
}

function TokenView({
  token,
  xs,
  ys,
  times,
  progress,
  scale,
  originX,
  originY,
  radius,
  highlight,
  dimmed,
  player,
  editable,
  onMove,
}: {
  token: BoardToken;
  xs: number[];
  ys: number[];
  times: number[];
  progress: SharedValue<number>;
  scale: number;
  originX: number;
  originY: number;
  radius: number;
  highlight: boolean;
  dimmed: boolean;
  player: StudioPlayer | undefined;
  editable: boolean;
  onMove?: (id: string, x: number, y: number) => void;
}) {
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  // A committed move re-bases the token; clear the gesture offset once the new position lands.
  useEffect(() => {
    resetOffset(dx, dy);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `token.x` / `token.y` are the trigger: a committed move re-bases the token, so the gesture offset resets
  }, [token.x, token.y, dx, dy]);

  const size = radius * 2 * scale;
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: (sample(progress.value, times, xs) - originX) * scale - size / 2 + dx.value },
      { translateY: (sample(progress.value, times, ys) - originY) * scale - size / 2 + dy.value },
    ],
  }));

  const pan = tokenPan({ token, scale, editable, onMove, dx, dy });

  const paint = TOKEN_PAINT[token.kind];
  const status =
    player?.availability === "unavailable" || player?.eligibility === "ineligible"
      ? STATUS_PAINT.unavailable
      : player?.availability === "doubtful" || player?.eligibility === "action_needed"
        ? STATUS_PAINT.doubtful
        : null;
  const ball = token.kind === "ball";
  const d = ball ? size * 0.45 : size;
  const text =
    token.number !== null ? String(token.number) : initials(token.label || token.role || "");
  const label = [
    highlight
      ? "You"
      : token.label || token.role || (token.kind === "opponent" ? "Opponent" : "Player"),
    token.role,
    status === STATUS_PAINT.unavailable ? "unavailable" : status ? "doubtful" : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessibilityLabel={label}
        accessibilityRole={editable ? "adjustable" : "image"}
        pointerEvents={editable ? "auto" : "none"}
        style={[
          {
            position: "absolute",
            // rtl-physical: origin for the physical translateX (the pitch is pinned LTR).
            left: 0,
            top: 0,
            width: size,
            height: size,
            alignItems: "center",
            justifyContent: "center",
            opacity: dimmed ? 0.5 : 1,
          },
          style,
        ]}
      >
        {highlight ? (
          <View
            style={{
              position: "absolute",
              width: size * 1.8,
              height: size * 1.8,
              borderRadius: size,
              borderWidth: 3,
              borderColor: "#ffffff",
            }}
          />
        ) : null}
        {status ? (
          <View
            style={{
              position: "absolute",
              width: size * 1.3,
              height: size * 1.3,
              borderRadius: size,
              borderWidth: 2,
              borderStyle: "dashed",
              borderColor: status,
            }}
          />
        ) : null}
        <View
          style={{
            width: d,
            height: d,
            borderRadius: d,
            backgroundColor: paint.fill,
            borderWidth: 1,
            borderColor: paint.stroke,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {!ball ? (
            <Text
              allowFontScaling={false}
              style={{
                color: paint.text,
                fontFamily: "BarlowCondensed_800ExtraBold",
                fontSize: Math.max(8, d * 0.46),
              }}
            >
              {text}
            </Text>
          ) : null}
        </View>
        {!ball && token.label && size > 16 ? (
          <Text
            allowFontScaling={false}
            numberOfLines={1}
            style={{
              position: "absolute",
              top: size * 1.02,
              width: size * 4,
              textAlign: "center",
              color: "#ffffff",
              fontFamily: "Barlow_600SemiBold",
              fontSize: Math.max(8, size * 0.3),
              textShadowColor: "rgba(0,0,0,0.8)",
              textShadowRadius: 2,
            }}
          >
            {highlight ? "You" : token.label}
          </Text>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

/** Which renderer draws the field: Skia (GPU) on iOS/Android, react-native-svg as the fallback. */
export type BoardRenderer = "skia" | "svg";
export const DEFAULT_BOARD_RENDERER: BoardRenderer = Platform.OS === "web" ? "svg" : "skia";

/**
 * A field board: the field layer is drawn with Skia on native (arrows draw themselves during
 * playback) or react-native-svg as the fallback; tokens are Animated views on top so playback
 * runs on the UI thread (Reanimated) and a coach can drag them (Gesture Handler).
 */
export function BoardView({
  content,
  width,
  highlightAthleteId,
  editable = false,
  onMoveToken,
  playing = false,
  onPlaybackEnd,
  squad,
  accessibilityLabel,
  renderer = DEFAULT_BOARD_RENDERER,
  realistic = false,
  aiCursors,
}: {
  content: BoardContent;
  width: number;
  highlightAthleteId?: string | null;
  editable?: boolean;
  onMoveToken?: (id: string, x: number, y: number) => void;
  playing?: boolean;
  onPlaybackEnd?: () => void;
  squad?: ReadonlyMap<string, StudioPlayer>;
  accessibilityLabel: string;
  renderer?: BoardRenderer;
  /** Coach Studio v2 (`studio.layout.v2`): the realistic pitch paint (Skia renderer). */
  realistic?: boolean;
  /** Academorix AI on a Live Board (ADR 0039): lime cursors with "Academorix AI for <name>". */
  aiCursors?: readonly AiCursorView[];
}) {
  const s = surfaceOf(content.surfaceId);
  const vb = s.viewBox;
  const scale = width / vb.w;
  const height = vb.h * scale;
  const r = tokenRadius(s.field.w);
  const paint = GROUND_PAINT[s.ground];
  const hidden = useMemo(
    () => new Set(content.layers.filter((l) => !l.visible).map((l) => l.id)),
    [content.layers],
  );

  const keys = useMemo(() => resolveKeyframes(content), [content]);
  const times = useMemo(() => keyframeTimes(content.frames), [content.frames]);
  const total = totalDuration(content);
  const progress = useSharedValue(0);
  const [keyframe, setKeyframe] = useState(Number.MAX_SAFE_INTEGER);

  useEffect(() => {
    if (!playing || !total) {
      cancelAnimation(progress);
      progress.value = 0;
      // oxlint-disable-next-line react/set-state-in-effect -- stopping playback resets the shown keyframe together with the animation value
      setKeyframe(Number.MAX_SAFE_INTEGER);
      return;
    }
    progress.value = 0;
    setKeyframe(0);
    // Arrows reveal with their step; positions animate on the UI thread.
    const timers = times.slice(0, -1).map((t, k) => setTimeout(() => setKeyframe(k + 1), t));
    progress.value = withTiming(total, { duration: total, easing: Easing.linear }, (done) => {
      if (done && onPlaybackEnd) scheduleOnRN(onPlaybackEnd);
    });
    return () => timers.forEach(clearTimeout);
  }, [playing, total, times, progress, onPlaybackEnd]);

  const arrows = visibleArrows(content, keyframe).filter((a) => !hidden.has(a.layerId));
  const stripes = 10;

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessible={!editable}
      // rtl-physical: a tactics pitch is a map — the two goals, the tokens' x coordinates and
      // the arrows are physical positions and never mirror. `direction: "ltr"` pins this
      // subtree so `left: 0` + translateX on the tokens is not swapped to `right` in Arabic.
      style={{ width, height, borderRadius: 12, overflow: "hidden", direction: "ltr" }}
    >
      {renderer === "skia" ? (
        <FieldSkia
          content={content}
          surface={s}
          width={width}
          height={height}
          hidden={hidden}
          arrows={arrows}
          radius={r}
          animateArrows={playing}
          realistic={realistic}
        />
      ) : (
        <Svg height={height} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} width={width}>
          <Rect fill={RUNOFF[s.ground]} height={vb.h} width={vb.w} x={vb.x} y={vb.y} />
          <Rect
            fill={paint.fill}
            height={s.field.h}
            width={s.field.w}
            x={s.field.x}
            y={s.field.y}
          />
          {s.ground === "grass"
            ? Array.from({ length: stripes }, (_, i) =>
                i % 2 ? (
                  <Rect
                    key={i}
                    fill={paint.stripe}
                    height={s.field.h}
                    width={s.field.w / stripes}
                    x={s.field.x + (i * s.field.w) / stripes}
                    y={s.field.y}
                  />
                ) : null,
              )
            : null}
          {s.markings.map((m, i) => (
            <Path
              key={i}
              d={markingPath(m)}
              fill={"fill" in m && m.fill ? paint.line : "none"}
              stroke={paint.line}
              strokeDasharray={m.dashed ? [0.6, 0.5] : undefined}
              strokeWidth={0.12}
            />
          ))}
          {content.zones
            .filter((z) => !hidden.has(z.layerId))
            .map((z) =>
              z.shape === "rect" ? (
                <Rect
                  key={z.id}
                  fill={ZONE_PAINT[z.tone]}
                  fillOpacity={0.25}
                  height={z.h}
                  stroke={ZONE_PAINT[z.tone]}
                  strokeWidth={0.12}
                  width={z.w}
                  x={z.x}
                  y={z.y}
                />
              ) : (
                <Ellipse
                  key={z.id}
                  cx={z.x + z.w / 2}
                  cy={z.y + z.h / 2}
                  fill={ZONE_PAINT[z.tone]}
                  fillOpacity={0.25}
                  rx={z.w / 2}
                  ry={z.h / 2}
                  stroke={ZONE_PAINT[z.tone]}
                  strokeWidth={0.12}
                />
              ),
            )}
          {content.equipment
            .filter((e) => !hidden.has(e.layerId))
            .map((e) => (
              <G key={e.id} rotation={e.rotation} origin={`${e.x}, ${e.y}`}>
                {e.kind === "goal" || e.kind === "mini_goal" ? (
                  <Rect
                    fill="none"
                    height={e.kind === "goal" ? 3 : 1.6}
                    stroke={EQUIPMENT_PAINT[e.kind]}
                    strokeWidth={0.2}
                    width={0.8}
                    x={e.x - 0.4}
                    y={e.y - (e.kind === "goal" ? 1.5 : 0.8)}
                  />
                ) : (
                  <Polygon
                    fill={EQUIPMENT_PAINT[e.kind]}
                    points={`${e.x},${e.y - r * 0.6} ${e.x + r * 0.5},${e.y + r * 0.4} ${e.x - r * 0.5},${e.y + r * 0.4}`}
                    stroke="#1a1a1a"
                    strokeWidth={0.06}
                  />
                )}
              </G>
            ))}
          {arrows.map((a) => {
            const ap = ARROW_PAINT[a.type];
            const pts = a.type === "dribble" ? wavyPoints(a.points, 0.35, 1.2) : [...a.points];
            return (
              <G key={a.id}>
                <Polyline
                  fill="none"
                  points={pts.join(" ")}
                  stroke={ap.color}
                  strokeDasharray={ap.dash ?? undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={ap.width}
                />
                <Polygon fill={ap.color} points={arrowHead(a.points, 0.9).join(" ")} />
              </G>
            );
          })}
          {content.notes
            .filter((n) => !hidden.has(n.layerId))
            .map((n) => (
              <SvgText
                key={n.id}
                fill="#ffffff"
                fontSize={r * 0.8}
                fontWeight="600"
                stroke="rgba(0,0,0,0.5)"
                strokeWidth={0.05}
                x={n.x}
                y={n.y}
              >
                {n.text}
              </SvgText>
            ))}
        </Svg>
      )}
      {content.tokens
        .filter((t) => !hidden.has(t.layerId))
        .map((t) => (
          <TokenView
            key={t.id}
            dimmed={!!highlightAthleteId && t.athleteId !== highlightAthleteId}
            editable={editable && !playing}
            highlight={!!highlightAthleteId && t.athleteId === highlightAthleteId}
            originX={vb.x}
            originY={vb.y}
            player={t.athleteId ? squad?.get(t.athleteId) : undefined}
            progress={progress}
            radius={r}
            scale={scale}
            times={times}
            token={t}
            xs={keys.map((k) => k.get(t.id)?.x ?? t.x)}
            ys={keys.map((k) => k.get(t.id)?.y ?? t.y)}
            onMove={onMoveToken}
          />
        ))}
      {(aiCursors ?? []).map((ai) =>
        ai.cursor ? (
          <AiCursorMark
            key={ai.key}
            label={ai.label}
            left={(ai.cursor.x - vb.x) * scale}
            top={(ai.cursor.y - vb.y) * scale}
          />
        ) : null,
      )}
    </View>
  );
}

/** One member's AI on the board (ADR 0039), as the phone draws it. */
export interface AiCursorView {
  key: string;
  /** "Academorix AI for Sara" — already translated. */
  label: string;
  cursor: { x: number; y: number } | null;
}

/** The lime AI pointer with its label; the label carries the meaning, not the colour. */
function AiCursorMark({ label, left, top }: { label: string; left: number; top: number }) {
  return (
    <View
      accessibilityLabel={label}
      accessible
      pointerEvents="none"
      style={{ position: "absolute", left, top, flexDirection: "row", alignItems: "flex-start" }}
    >
      <Svg height={18} viewBox="0 0 12 18" width={12}>
        <Polygon
          fill={AI_CURSOR_PAINT.fill}
          points="0,0 0,16 4.5,12 11,12"
          stroke={AI_CURSOR_PAINT.outline}
          strokeWidth={1}
        />
      </Svg>
      <Text
        className="font-body-semibold text-xs"
        style={{
          marginTop: 14,
          backgroundColor: AI_CURSOR_PAINT.fill,
          color: AI_CURSOR_PAINT.labelText,
          borderRadius: 4,
          paddingHorizontal: 4,
          paddingVertical: 1,
          overflow: "hidden",
        }}
      >
        {label}
      </Text>
    </View>
  );
}
