/*
 * The live pulse (kit: `mk-live`; the mobile look in cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md
 * section 6). One shared piece for everything that says "live now": the dot in a live chip, the ring
 * around a live story, the live match header. It is one of the only things that loops, and a
 * screen carries at most one loop: every pulse asks `haloRegistry` and only the newest mounted one
 * runs, the others show the settled dot. Transform and opacity only (an expanding ring that fades
 * out), one timing loop, cancelled on unmount. Reduced motion shows the settled dot and no ring.
 *
 * Colour is never the only signal: the chip carries the word, the story ring carries its tag, and
 * the pulse itself is decorative and hidden from assistive tech. `live` false (scheduled, ended,
 * paused for review) draws nothing that moves and no loop is registered.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { haloRegistry } from "@/src/components/ui/live-pulse-claim";
import { useReducedMotion } from "@/src/components/motion/motion";
import { EASE } from "@/src/constants/motion-tokens.constant";

/** One pulse takes this long (ms); the ring is at rest for the last part of it. */
const PULSE_MS = 1800;
const BURST = Easing.bezier(...EASE.burst);

let nextId = 1;

/** True while this pulse holds the one loop of the screen. Registers only while `want`. */
function useHaloOwner(want: boolean): boolean {
  const [id] = useState(() => nextId++);
  useEffect(() => {
    if (!want) return undefined;
    return haloRegistry.claim(id);
  }, [want, id]);
  const owner = useSyncExternalStore(
    haloRegistry.subscribe,
    () => haloRegistry.owner(),
    () => null,
  );
  return want && owner === id;
}

/** The loop itself: a 0 to 1 value that repeats while `running`, parked at 0 otherwise. */
function usePulseProgress(running: boolean) {
  const progress = useSharedValue(0);
  useEffect(() => {
    if (!running) {
      cancelAnimation(progress);
      progress.set(0);
      return undefined;
    }
    progress.set(0);
    progress.set(withRepeat(withTiming(1, { duration: PULSE_MS, easing: BURST }), -1, false));
    return () => cancelAnimation(progress);
  }, [running, progress]);
  return progress;
}

/** An expanding, fading ring: a colour layer scaled from 1 to `grow`, opacity from `peak` to 0. */
function useRingStyle(progress: ReturnType<typeof usePulseProgress>, grow: number, peak: number) {
  return useAnimatedStyle(() => {
    const p = progress.get();
    return { opacity: peak * (1 - p), transform: [{ scale: 1 + (grow - 1) * p }] };
  });
}

export type LivePulseTone = "danger" | "onDanger";

const DOT: Record<LivePulseTone, string> = {
  danger: "bg-danger",
  onDanger: "bg-danger-foreground",
};

/**
 * The live dot. `live` (default true) turns the loop on; false is a plain still dot. `tone` is the
 * dot on the page (`danger`) or on a danger chip (`onDanger`).
 */
export function LivePulse({
  live = true,
  size = 8,
  tone = "danger",
  testID,
}: {
  live?: boolean;
  size?: number;
  tone?: LivePulseTone;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const running = useHaloOwner(live && !reduced);
  const progress = usePulseProgress(running);
  const ring = useRingStyle(progress, 2.6, 0.55);
  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      {running ? (
        <Animated.View className={`absolute inset-0 rounded-full ${DOT[tone]}`} style={ring} />
      ) : null}
      <View className={`size-full rounded-full ${DOT[tone]}`} />
    </View>
  );
}

/**
 * A ring that pulses outwards around a round thing (the live story ring, a live avatar). Fills its
 * parent's box, so give the parent the ring's size and round corners. Settled = nothing drawn.
 */
export function LivePulseRing({
  live = true,
  borderWidth = 2,
  testID,
}: {
  live?: boolean;
  borderWidth?: number;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const running = useHaloOwner(live && !reduced);
  const progress = usePulseProgress(running);
  const ring = useRingStyle(progress, 1.18, 0.7);
  if (!running) return null;
  return (
    <Animated.View
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute inset-0 rounded-full border-danger"
      style={[{ borderWidth }, ring]}
    />
  );
}

/**
 * The live chip: the pulsing dot and the word ("Live"), on the danger ground. The word is the
 * signal; the dot is the pulse. Pass the translated word.
 */
export function LiveChip({
  label,
  live = true,
  testID,
}: {
  label: string;
  live?: boolean;
  testID?: string;
}) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={label}
      className="flex-row items-center gap-1.5 self-start rounded-full bg-danger px-2.5 py-1"
    >
      <LivePulse live={live} size={7} tone="onDanger" />
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        className="font-body-bold text-xs uppercase text-danger-foreground"
      >
        {label}
      </Text>
    </View>
  );
}
