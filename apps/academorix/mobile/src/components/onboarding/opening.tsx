import { PICTOGRAMS, type PictogramShape } from "@academorix/brand/pictograms";
import type { OpeningSchedule } from "@academorix/ui/opening";
import { useThemeColor } from "heroui-native";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { AppState, Platform, Pressable, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Ellipse, Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { useBrandMarkColor } from "@/src/components/brand/mark-color";
import * as Haptics from "@/src/functions/haptics.function";
import { useT } from "@/src/components/i18n/i18n";
import { onLaunchScreenHidden } from "@/src/functions/launch-screen.function";
import { OPENING_BEATS } from "@/src/constants/opening-beats.constant";
import type { OpeningSport } from "@/src/types/opening-beats.type";
import {
  beatCrossed,
  createOpeningRun,
  markStyleAt,
  openedByLink,
  pictureAt,
  ringGlyphAt,
  scheduleOf,
  subscribeLinkOpened,
  type OpeningEnd,
  type OpeningImpactKind,
  type OpeningPlan,
  type OpeningRun,
} from "@/src/functions/opening-model.function";

/*
 * The first-open opening (ACA-2835; boards `MobileFirstOpenTimelineP1` / `P2`, `MobileFirstOpenBeats`,
 * `MobileFirstOpenStates`): from the launch screen's symbol, ten sport pictograms cut on the beats,
 * stand on a ring that closes into the Academorix mark, the mark lands and rests, then the welcome's
 * page 1 takes over (spec 057 V.32). Once per install, before the welcome slides; `app/welcome.tsx`
 * decides whether it plays and mounts page 1 at the hand-off.
 *
 * - One clock: a `useFrameCallback` started on the first frame after the launch screen is gone
 *   (`functions/launch-screen.function.ts`, hidden with no fade). Every layer is a pure function of it
 *   (`pictureAt`, on the desktop's own timeline, `@academorix/ui/opening`): cuts are instant, the ring
 *   and the mark follow the desktop's curves, no springs.
 * - Impacts (`opening-beats.ts`): each fired from the frame that crosses its beat, through
 *   `@/lib/haptics` (the member's setting). A skip, the app going to the background or the end drops
 *   every one still to come. No sound, ever.
 * - Reduce Motion (`plan.still`): the final frame, the mark still, for 1.5 s, no haptic. Haptics off
 *   (the member's setting, or the system's: iOS drops impacts itself; on Android
 *   `performAndroidHapticsAsync` follows Touch feedback): the same motion, silent.
 * - Tap anywhere to skip: the whole screen is one button labelled "Tap to skip", the same words as
 *   the hint under the mark. A link arriving while it plays ends it at once.
 * - The mark and the ring hold no text, so they never mirror in Arabic; only the hint changes.
 */

const IOS_IMPACT = {
  light: Haptics.ImpactFeedbackStyle.Light,
  rigid: Haptics.ImpactFeedbackStyle.Rigid,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
} as const;

// Android's own constants follow the system's Touch feedback setting; the vibrator calls do not.
const ANDROID_HAPTIC = {
  light: Haptics.AndroidHaptics.Clock_Tick,
  rigid: Haptics.AndroidHaptics.Context_Click,
  heavy: Haptics.AndroidHaptics.Long_Press,
} as const;

function fireImpact(haptic: OpeningImpactKind) {
  void (Platform.OS === "android"
    ? Haptics.performAndroidHapticsAsync(ANDROID_HAPTIC[haptic])
    : Haptics.impactAsync(IOS_IMPACT[haptic]));
}

export function Opening({
  plan,
  onDone,
}: {
  plan: OpeningPlan;
  onDone: (how: OpeningEnd, ms: number) => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const schedule = useMemo(() => scheduleOf(OPENING_BEATS), []);
  const beatTimes = useMemo(() => plan.impacts.map((i) => i.at), [plan]);
  const { endsAt, still } = plan;
  // Ms since the clock's first frame; -1 is the launch screen (the symbol alone) until then.
  const time = useSharedValue(-1);
  const last = useSharedValue(-1);
  // 1 while the clock may still hand over / fire an impact; set to 0 on the way out.
  const live = useSharedValue(1);
  const audible = useSharedValue(plan.impacts.length > 0 ? 1 : 0);
  const run = useRef<OpeningRun | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  const linked = useSyncExternalStore(subscribeLinkOpened, openedByLink);

  const fireBeat = useCallback((index: number) => run.current?.beat(index), []);
  const handOver = useCallback(() => run.current?.end(), []);

  const clock = useFrameCallback((frame) => {
    "worklet";
    const now = frame.timeSinceFirstFrame;
    const before = last.get();
    last.set(now);
    time.set(now);
    if (audible.get() === 1) {
      const beat = beatCrossed(beatTimes, before, now);
      if (beat >= 0) scheduleOnRN(fireBeat, beat);
    }
    if (now >= endsAt && live.get() === 1) {
      live.set(0);
      audible.set(0);
      scheduleOnRN(handOver);
    }
  }, false);

  useEffect(() => {
    const r = createOpeningRun({
      plan,
      impact: fireImpact,
      onDone: (how, ms) => done.current(how, ms),
    });
    run.current = r;
    const stopWaiting = onLaunchScreenHidden(() => clock.setActive(true));
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") return;
      audible.set(0);
      r.background();
    });
    return () => {
      stopWaiting();
      appState.remove();
      audible.set(0);
      live.set(0);
      clock.setActive(false);
      r.stop();
      run.current = null;
    };
  }, [plan, clock, audible, live]);

  const stop = useCallback(
    (how: "skip" | "link") => {
      audible.set(0);
      live.set(0);
      clock.setActive(false);
      if (how === "skip") run.current?.skip();
      else run.current?.link();
    },
    [audible, live, clock],
  );

  useEffect(() => {
    if (linked) stop("link");
  }, [linked, stop]);

  const foreground = useThemeColor("foreground");
  const muted = useThemeColor("muted");
  const mark = useBrandMarkColor();
  const hintStyle = useAnimatedStyle(() => ({ opacity: still || time.get() >= 0 ? 1 : 0 }));
  const label = t("mobile.welcome.introSkip");
  const box = OPENING_BEATS.box;

  return (
    <View testID="welcome.opening" className="flex-1 bg-background">
      {/* pressed-ok: one full-screen tap zone; the opening ending at once is its response */}
      <Pressable
        testID="welcome.opening.skip"
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => stop("skip")}
        className="flex-1"
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute inset-0 items-center justify-center"
          // rtl-physical: the sports, the ring and the mark are drawn, not read; they never mirror.
          style={{ direction: "ltr" }}
        >
          <View style={{ width: box, height: box }}>
            {OPENING_BEATS.cuts.map((c, i) => (
              <CutLayer
                key={`cut-${c.sport}`}
                index={i}
                sport={c.sport}
                color={foreground}
                time={time}
                schedule={schedule}
                still={still}
              />
            ))}
            {OPENING_BEATS.cuts.map((c, i) => (
              <RingLayer
                key={`ring-${c.sport}`}
                index={i}
                sport={c.sport}
                color={muted}
                time={time}
                schedule={schedule}
                still={still}
              />
            ))}
            <MarkLayer color={mark} time={time} schedule={schedule} still={still} />
          </View>
        </View>
        <Animated.View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute inset-x-0 items-center"
          style={[{ bottom: insets.bottom + 16 }, hintStyle]}
        >
          <Text className="font-body text-center text-sm leading-5 text-muted">{label}</Text>
        </Animated.View>
      </Pressable>
    </View>
  );
}

type LayerProps = {
  time: SharedValue<number>;
  schedule: OpeningSchedule;
  still: boolean;
  color: string;
};

/** One sport, filling the centre box, shown only on its own beat (an instant cut). */
function CutLayer({
  index,
  sport,
  time,
  schedule,
  still,
  color,
}: LayerProps & { index: number; sport: OpeningSport }) {
  const style = useAnimatedStyle(() => ({
    opacity: pictureAt(schedule, time.get(), still).cut === index ? 1 : 0,
  }));
  return (
    <Animated.View className="absolute inset-0" style={style}>
      <SportGlyph sport={sport} size={OPENING_BEATS.box} color={color} />
    </Animated.View>
  );
}

/** One sport on the ring: it stands at the ring's radius, then closes in, shrinks and fades. */
function RingLayer({
  index,
  sport,
  time,
  schedule,
  still,
  color,
}: LayerProps & { index: number; sport: OpeningSport }) {
  const count = OPENING_BEATS.cuts.length;
  const radius = OPENING_BEATS.ringRadius;
  const style = useAnimatedStyle(() => {
    const g = ringGlyphAt(index, count, pictureAt(schedule, time.get(), still).ring, radius);
    return {
      opacity: g.opacity,
      transform: [{ translateX: g.x }, { translateY: g.y }, { scale: g.scale }],
    };
  });
  const size = OPENING_BEATS.ringSize;
  const inset = (OPENING_BEATS.box - size) / 2;
  return (
    <Animated.View
      className="absolute"
      // rtl-physical: centred in the centre box inside the LTR-pinned stage; the ring never mirrors.
      style={[{ top: inset, left: inset, width: size, height: size }, style]}
    >
      <SportGlyph sport={sport} size={size} color={color} />
    </Animated.View>
  );
}

/** The Academorix mark: the launch screen's symbol, then arriving as the ring closes, then at rest. */
function MarkLayer({ time, schedule, still, color }: LayerProps) {
  const style = useAnimatedStyle(() => {
    const m = markStyleAt(pictureAt(schedule, time.get(), still).mark);
    return { opacity: m.opacity, transform: [{ scale: m.scale }] };
  });
  return (
    <Animated.View className="absolute inset-0 items-center justify-center" style={style}>
      <MarkGlyph color={color} />
    </Animated.View>
  );
}

/** The A mark, filled, at the launch screen's size. */
function MarkGlyph({ color }: { color: string }) {
  const size = OPENING_BEATS.box;
  const shapes: readonly PictogramShape[] = PICTOGRAMS.symbol;
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill={color}>
      {shapes.map((s, i) => (
        <Path key={i} d={s.d} />
      ))}
    </Svg>
  );
}

/**
 * The launch screen's picture (the symbol alone, centred) while the welcome reads its install
 * flags, so nothing blinks between the launch screen and the opening.
 */
export function LaunchMark() {
  const mark = useBrandMarkColor();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="flex-1 items-center justify-center bg-background"
    >
      <MarkGlyph color={mark} />
    </View>
  );
}

/** A sport pictogram at any size, on its 24 grid, with the boards' stroke. */
function SportGlyph({ sport, size, color }: { sport: OpeningSport; size: number; color: string }) {
  const shapes: readonly PictogramShape[] = PICTOGRAMS[sport];
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={OPENING_BEATS.stroke}
      strokeLinecap="square"
      strokeLinejoin="miter"
    >
      {shapes.map((s, i) =>
        s.tag === "circle" ? (
          <Circle key={i} cx={s.cx} cy={s.cy} r={s.r} />
        ) : s.tag === "ellipse" ? (
          <Ellipse key={i} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} />
        ) : (
          <Path key={i} d={s.d} />
        ),
      )}
    </Svg>
  );
}
