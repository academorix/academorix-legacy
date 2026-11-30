import type { CommunityReactionSummary } from "@academorix/domain";
import { router } from "expo-router";
import { Plus } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { I18nManager, Pressable, Text, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOutUp,
  ZoomIn,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { panGesture, raceGestures, tapGesture } from "@/src/functions/gestures.function";
import { formatNumber } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

import { myReaction, useReact } from "./hooks";

/*
 * The reaction feel: a long-press tray (slide, release to choose), a pop on the chosen emoji, a
 * rolling count, floating emoji, and a small cluster of the most used ones. Counts only: the server
 * never says who reacted, and nothing here is logged or tracked.
 */

// --- floating emoji ---------------------------------------------------------------------------------

export interface Floater {
  id: number;
  emoji: string;
  dx: number;
  delay: number;
  size: number;
  rise: number;
}

function FloaterView({ f, onDone }: { f: Floater; onDone: (id: number) => void }) {
  const reduce = useReducedMotion();
  const y = useSharedValue(0);
  const o = useSharedValue(0);
  const s = useSharedValue(reduce ? 1 : 0.4);
  useEffect(() => {
    const done = (finished?: boolean) => {
      "worklet";
      if (finished) runOnJS(onDone)(f.id);
    };
    if (!reduce) {
      y.value = withDelay(f.delay, withTiming(-f.rise, { duration: 1300 }));
      s.value = withDelay(f.delay, withSpring(1, { damping: 7 }));
    }
    o.value = withDelay(
      f.delay,
      withSequence(
        withTiming(1, { duration: 120 }),
        withDelay(reduce ? 500 : 700, withTiming(0, { duration: 400 }, done)),
      ),
    );
  }, [f, reduce, y, o, s, onDone]);
  const style = useAnimatedStyle(() => ({
    opacity: o.value,
    transform: [{ translateX: f.dx }, { translateY: y.value }, { scale: s.value }],
  }));
  return (
    <Animated.Text style={[{ position: "absolute", fontSize: f.size }, style]}>
      {f.emoji}
    </Animated.Text>
  );
}

/** Emoji that float up from where this is placed. `spawn(emoji, n)` adds some; mount `element` at the origin. */
export function useFloaters() {
  const [items, setItems] = useState<Floater[]>([]);
  const next = useRef(1);
  const spawn = useCallback(
    (
      emoji: string,
      opts: { count?: number; size?: number; rise?: number; spread?: number } = {},
    ) => {
      const { count = 1, size = 28, rise = 180, spread = 28 } = opts;
      setItems((cur) =>
        [
          ...cur,
          ...Array.from({ length: count }, (_, i) => ({
            id: next.current++,
            emoji,
            dx: (Math.random() - 0.5) * 2 * spread,
            delay: i * 140,
            size,
            rise: rise * (0.8 + Math.random() * 0.4),
          })),
        ].slice(-14),
      );
    },
    [],
  );
  const done = useCallback((id: number) => setItems((cur) => cur.filter((f) => f.id !== id)), []);
  const element = (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {items.map((f) => (
        <FloaterView key={f.id} f={f} onDone={done} />
      ))}
    </View>
  );
  return { spawn, element };
}

// --- rolling count ----------------------------------------------------------------------------------

/** A number that rolls to its new value (fade up) instead of swapping; no motion when reduced. */
export function RollingCount({ value, className }: { value: number; className: string }) {
  const reduce = useReducedMotion();
  const label =
    value >= 1000
      ? formatNumber(value, { notation: "compact", maximumFractionDigits: 1 })
      : formatNumber(value);
  return (
    <View className="overflow-hidden">
      <Text className={`${className} opacity-0`}>{label}</Text>
      <Animated.Text
        key={value}
        entering={reduce ? undefined : FadeInDown.duration(200)}
        exiting={reduce ? undefined : FadeOutUp.duration(200)}
        className={`${className} absolute inset-x-0 text-center`}
      >
        {label}
      </Animated.Text>
    </View>
  );
}

// --- summary cluster --------------------------------------------------------------------------------

export const reactionTotal = (reactions: readonly CommunityReactionSummary[]) =>
  reactions.reduce((n, r) => n + r.count, 0);

/** Up to three most-used emoji stacked, then the count; tapping opens the per-emoji counts. */
export function ReactionSummary({
  reactions,
  onMedia = false,
  testID,
  countClass,
}: {
  reactions: readonly CommunityReactionSummary[];
  onMedia?: boolean;
  testID: string;
  countClass?: string;
}) {
  const { t } = useI18n();
  const total = reactionTotal(reactions);
  const top = [...reactions]
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  const open = () =>
    router.push({
      pathname: "/community/reactions",
      params: { summary: JSON.stringify(top.length ? sortedAll(reactions) : []) },
    });
  return (
    <PressableScale
      testID={`${testID}.summary`}
      accessibilityRole="button"
      accessibilityLabel={t("mobile.community.reactions.summary", { count: total })}
      disabled={total === 0}
      hitSlop={8}
      onPress={open}
      className={`min-h-5 flex-row items-center justify-center gap-1 ${onMedia ? "rounded-full bg-black/55 px-2 py-0.5" : ""}`}
    >
      {top.length ? (
        <View className="flex-row items-center">
          {top.map((r, i) => (
            <View
              key={r.emoji}
              style={{ zIndex: 3 - i }}
              className={`size-5 items-center justify-center rounded-full border ${i > 0 ? "-ms-1.5" : ""} ${
                onMedia ? "border-white/30 bg-black/60" : "border-background bg-surface-secondary"
              }`}
            >
              <Text className="text-[11px]">{r.emoji}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <RollingCount
        value={total}
        className={
          countClass ?? `font-body-semibold text-xs ${onMedia ? "text-white" : "text-foreground"}`
        }
      />
    </PressableScale>
  );
}

const sortedAll = (reactions: readonly CommunityReactionSummary[]) =>
  [...reactions]
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((r) => [r.emoji, r.count] as const);

// --- the tray ---------------------------------------------------------------------------------------

const ITEM = 44;
const PAD = 8;
export const trayWidth = (n: number) => (n + 1) * ITEM + PAD * 2;

function TrayItem({
  hovered,
  children,
  onPress,
  label,
  testID,
  reduce,
}: {
  hovered: boolean;
  children: React.ReactNode;
  onPress?: () => void;
  label: string;
  testID: string;
  reduce: boolean;
}) {
  const s = useSharedValue(1);
  useEffect(() => {
    if (reduce) return;
    s.value = withSpring(hovered ? 1.6 : 1, { damping: 12, stiffness: 220 });
  }, [hovered, reduce, s]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: (s.value - 1) * -14 }, { scale: s.value }],
  }));
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: hovered }}
      onPress={onPress}
      style={{ width: ITEM, height: ITEM }}
      className="items-center justify-center"
    >
      <Animated.View
        style={style}
        className={hovered && reduce ? "rounded-full bg-surface-secondary p-1" : ""}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * The index under the finger, kept in a ref so a gesture callback always reads the latest value
 * (the gesture config is rebuilt on render; a state read there could be one frame behind). The ref
 * is only touched by `get` and `set`, called from gesture callbacks, never while rendering.
 */
function useIndexCell(initial = -1) {
  const ref = useRef(initial);
  return useMemo(
    () => ({
      get: () => ref.current,
      set: (value: number) => {
        ref.current = value;
      },
    }),
    [],
  );
}

/** The floating pill. `hover` is the index under the finger (the "+" is `emojis.length`). */
export function ReactionTray({
  emojis,
  hover,
  mine,
  onPick,
  onMore,
  testID,
}: {
  emojis: readonly string[];
  hover: number;
  mine: string | null;
  onPick: (emoji: string) => void;
  onMore: () => void;
  testID: string;
}) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  return (
    <Animated.View
      entering={reduce ? FadeIn.duration(120) : ZoomIn.springify().damping(14)}
      style={{ width: trayWidth(emojis.length), padding: PAD }}
      className="flex-row rounded-full border border-border bg-surface shadow-lg"
      testID={`${testID}.tray`}
    >
      {emojis.map((e, i) => (
        <TrayItem
          key={e}
          reduce={reduce}
          hovered={hover === i}
          testID={`${testID}.tray.${e}`}
          label={
            mine === e
              ? t("mobile.community.emoji.remove", { emoji: e })
              : t("mobile.community.emoji.set", { emoji: e })
          }
          onPress={() => onPick(e)}
        >
          <Text className="text-2xl">{e}</Text>
        </TrayItem>
      ))}
      <TrayItem
        reduce={reduce}
        hovered={hover === emojis.length}
        testID={`${testID}.tray.more`}
        label={t("mobile.community.react.more")}
        onPress={onMore}
      >
        <View className="size-8 items-center justify-center rounded-full bg-surface-secondary">
          <Icon as={Plus} size={18} color="muted" />
        </View>
      </TrayItem>
    </Animated.View>
  );
}

// --- the react button -------------------------------------------------------------------------------

/**
 * The react button. Tap toggles the first quick reaction (or removes mine); press and hold opens the
 * tray, slide to an emoji and release to choose (a light tick per emoji crossed, a medium one on
 * choose); the "+" opens the full picker. The chosen emoji pops on the button and floats up.
 */
export function ReactButton({
  targetType,
  targetId,
  reactions,
  canReact = true,
  testID,
  size = 48,
  onMedia = false,
  trayAlign = "end",
  className,
}: {
  targetType: "post" | "comment" | "live";
  targetId: string;
  reactions: readonly CommunityReactionSummary[];
  canReact?: boolean;
  testID: string;
  size?: number;
  onMedia?: boolean;
  trayAlign?: "start" | "end";
  className?: string;
}) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const { react, quick, quickAll } = useReact();
  const mine = myReaction(reactions);
  const total = reactionTotal(reactions);
  const { spawn, element } = useFloaters();
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(-1);
  const hoverAt = useIndexCell();
  const pop = useSharedValue(1);
  const seen = useRef(mine);
  const n = quickAll.length;

  useEffect(() => {
    if (seen.current === mine) return;
    seen.current = mine;
    if (mine && !reduce)
      pop.value = withSequence(
        withTiming(0.6, { duration: 0 }),
        withSpring(1, { damping: 5, stiffness: 260 }),
      );
  }, [mine, reduce, pop]);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  const more = () =>
    router.push({
      pathname: "/community/emoji",
      params: { targetType, targetId, current: mine ?? "" },
    });
  const choose = (emoji: string, strong: boolean) => {
    if (!canReact) return;
    if (mine !== emoji) spawn(emoji, { count: 1 });
    react(targetType, targetId, emoji, reactions, { strong });
  };
  const toggle = () => choose(mine ?? quick, false);

  const rtl = I18nManager.isRTL;
  const indexAt = (x: number, y: number) => {
    if (y > size * 0.35 || y < -(size + 90)) return -1;
    const lx = rtl ? size - x : x;
    const left = trayAlign === "end" ? size - trayWidth(n) : 0;
    const i = Math.floor((lx - left - PAD) / ITEM);
    return i >= 0 && i <= n ? i : -1;
  };

  const pan = panGesture()
    .activateAfterLongPress(320)
    .runOnJS(true)
    .enabled(canReact)
    .onStart(() => {
      hoverAt.set(-1);
      setHover(-1);
      setOpen(true);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    })
    .onUpdate((e) => {
      const i = indexAt(e.x, e.y);
      if (i !== hoverAt.get()) {
        hoverAt.set(i);
        setHover(i);
        if (i >= 0) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
    })
    .onEnd(() => {
      const i = hoverAt.get();
      if (i === n) more();
      else if (i >= 0 && quickAll[i]) choose(quickAll[i]!, true);
    })
    .onFinalize(() => {
      hoverAt.set(-1);
      setHover(-1);
      setOpen(false);
    });
  const tap = tapGesture()
    .maxDuration(300)
    .runOnJS(true)
    .enabled(canReact)
    .onEnd((_e, ok) => {
      if (ok) toggle();
    });
  const gesture = raceGestures(pan, tap);

  return (
    // Claims the touch for this button: inside a pressable card (the list feed), the card's own
    // onPress would otherwise fire too and open the post on every reaction.
    <View
      style={{ width: size, height: size }}
      className={className}
      onStartShouldSetResponder={() => true}
    >
      <GestureDetector gesture={gesture}>
        <Animated.View
          testID={testID}
          accessible
          accessibilityRole="button"
          accessibilityLabel={
            mine
              ? t("mobile.community.react.remove", { emoji: mine, count: total })
              : t("mobile.community.react.add", { emoji: quick, count: total })
          }
          accessibilityState={{ disabled: !canReact, selected: !!mine }}
          accessibilityActions={[
            {
              name: "activate",
              label: mine
                ? t("mobile.community.emoji.remove", { emoji: mine })
                : t("mobile.community.emoji.set", { emoji: quick }),
            },
            { name: "more", label: t("mobile.community.react.more") },
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === "more") more();
            else toggle();
          }}
          style={[{ width: size, height: size, borderRadius: size / 2 }, popStyle]}
          className={`items-center justify-center border ${
            onMedia ? "border-white/60 bg-black/45" : "border-border bg-surface"
          } ${mine ? "border-2" : ""} ${canReact ? "" : "opacity-50"}`}
        >
          <Text style={{ fontSize: size * 0.5 }}>{mine ?? quick}</Text>
        </Animated.View>
      </GestureDetector>
      <View
        pointerEvents="none"
        style={{ position: "absolute", width: size, height: size, top: 0, left: 0 }}
      >
        {element}
      </View>
      {open ? (
        <View
          pointerEvents="none"
          style={{ position: "absolute", bottom: size + 8, zIndex: 20 }}
          className={trayAlign === "end" ? "end-0" : "start-0"}
        >
          <ReactionTray
            emojis={quickAll}
            hover={hover}
            mine={mine}
            testID={testID}
            onPick={() => undefined}
            onMore={more}
          />
        </View>
      ) : null}
    </View>
  );
}
