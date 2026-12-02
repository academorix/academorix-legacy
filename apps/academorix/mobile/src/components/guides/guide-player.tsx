import { router, usePathname } from "expo-router";
import { Button } from "heroui-native";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { AccessibilityInfo, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

import {
  measureGuideTarget,
  onGuideTargetPressed,
  onGuideTargetsChange,
  type TargetBox,
} from "./guide-targets";
import {
  ANCHOR_WAIT_MS,
  guideReducer,
  startGuide,
  type GuideEvent,
  type GuideState,
  type MobileGuideStep,
} from "./guide-model";

/*
 * Mobile's one guide player (plan ai-full-scope §15): the same rules as the console's — a ring
 * around the anchor (`GuideTarget`), a bubble with the step, dots, Back / Next / Later, route
 * changes through expo-router, waiting for an anchor (a centred bubble when it never shows), press
 * steps that go on only when the person presses the control themself, RTL (React Native mirrors the
 * rows with the layout direction), reduced motion (no fades) and `announceForAccessibility` on every step. Used
 * by Settings → Replay tours (src/app/tours.tsx) and AI / saved guides (`GuideHost`).
 *
 * The overlay lets presses through to the spotlighted control: the ring and the dim layer draw
 * nothing pressable (`pointerEvents="none"`), so the person presses the real control and its
 * `GuideTarget` reports the press; the player never presses anything.
 */

export interface GuideLabels {
  back: string;
  next: string;
  done: string;
  later: string;
  progress: (n: number, total: number) => string;
}

export function GuidePlayer({
  steps,
  labels,
  onEnd,
}: {
  steps: readonly MobileGuideStep[];
  labels: GuideLabels;
  onEnd: (how: "done" | "later", index: number) => void;
}) {
  const pathname = usePathname();
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const path = useRef(pathname);
  // oxlint-disable-next-line react/refs -- latest-value ref: the reducer reads the current path when a guide event arrives
  path.current = pathname;
  const [state, dispatch] = useReducer(
    // oxlint-disable-next-line react/refs -- the reducer reads the path ref when an event is dispatched, never while rendering
    (s: GuideState, e: GuideEvent) => guideReducer(steps, s, e, path.current),
    undefined,
    () => startGuide(steps, pathname),
  );
  const [box, setBox] = useState<TargetBox | null>(null);
  const step = steps[state.index];

  useEffect(() => {
    if (state.ended) onEnd(state.ended, state.index);
  }, [state.ended, state.index, onEnd]);

  // Another screen: go there with the person's own router, then wait for the anchor.
  useEffect(() => {
    if (state.phase !== "route" || !step?.pathname) return;
    if (step.pathname === pathname) dispatch({ type: "routeReady" });
    else router.push(step.pathname as never);
  }, [state.phase, step?.pathname, pathname]);

  // Waiting for the anchor to mount and measure.
  useEffect(() => {
    if (state.phase !== "anchor" || !step?.anchor) return;
    let alive = true;
    const started = Date.now();
    const look = async () => {
      const b = await measureGuideTarget(step.anchor!);
      if (!alive) return;
      if (b) {
        setBox(b);
        dispatch({ type: "anchorFound" });
      } else if (Date.now() - started > ANCHOR_WAIT_MS) dispatch({ type: "anchorMissing" });
    };
    const id = setInterval(() => void look(), 200);
    const off = onGuideTargetsChange(() => void look());
    void look();
    return () => {
      alive = false;
      clearInterval(id);
      off();
    };
  }, [state.phase, step?.anchor]);

  // A press step: the person pressed the real control (its GuideTarget says so).
  useEffect(() => {
    if (state.phase !== "shown" || step?.kind !== "wait_for_action" || !step.anchor) return;
    return onGuideTargetPressed((id) => {
      if (id === step.anchor) dispatch({ type: "anchorPressed" });
    });
  }, [state.phase, step]);

  // Each shown step is announced (VoiceOver / TalkBack).
  useEffect(() => {
    if (state.phase !== "shown" || !step) return;
    // oxlint-disable-next-line react/set-state-in-effect -- a step with no anchor on screen drops the old highlight box as it is announced
    if (state.missing || !step.anchor) setBox(null);
    AccessibilityInfo.announceForAccessibility(
      [step.title, labels.progress(state.index + 1, steps.length), step.body]
        .filter(Boolean)
        .join(". "),
    );
  }, [state.phase, state.index, state.missing, step, steps.length, labels]);

  const later = useCallback(() => dispatch({ type: "later" }), []);
  if (state.ended || !step) return null;
  const shown = state.phase === "shown";
  const waiting = step.kind === "wait_for_action" && !state.missing;
  const last = state.index >= steps.length - 1;
  const bubbleTop = box
    ? box.y + box.height + 12 + 180 < window.height
      ? box.y + box.height + 12
      : Math.max(48, box.y - 12 - 180)
    : Math.max(48, window.height / 2 - 90);

  return (
    <View pointerEvents="box-none" className="absolute inset-0" style={{ zIndex: 50 }}>
      <View pointerEvents="none" className="absolute inset-0 bg-background/50" />
      {shown && box ? (
        <View
          pointerEvents="none"
          className="absolute rounded-xl border-2 border-accent"
          style={{
            left: box.x - 6,
            top: box.y - 6,
            width: box.width + 12,
            height: box.height + 12,
          }}
        />
      ) : null}
      {shown ? (
        <Animated.View
          accessibilityViewIsModal={false}
          className="absolute mx-4 rounded-2xl border border-separator bg-overlay p-4"
          // Reduced motion: the bubble appears without a fade.
          entering={reduced ? undefined : FadeIn.duration(160)}
          style={{ top: bubbleTop, left: 0, right: 0 }}
        >
          <View
            accessible
            accessibilityLabel={labels.progress(state.index + 1, steps.length)}
            className="mb-3 flex-row items-center gap-1"
          >
            {steps.map((_, i) => (
              <View
                key={i}
                className={`h-1 flex-1 rounded-full ${i <= state.index ? "bg-accent" : "bg-separator"}`}
              />
            ))}
          </View>
          <Text
            accessibilityRole="header"
            className="font-heading-semibold text-lg text-foreground"
          >
            {step.title}
          </Text>
          {step.body ? <Text className="mt-1 font-body text-muted">{step.body}</Text> : null}
          {waiting ? (
            <Text className="mt-2 font-body-semibold text-foreground">
              {t("mobile.ai.ui.pressHere")}
            </Text>
          ) : null}
          <View className="mt-4 flex-row items-center justify-between gap-2">
            <Button
              accessibilityLabel={labels.back}
              isDisabled={state.index === 0}
              size="sm"
              variant="secondary"
              onPress={() => dispatch({ type: "back" })}
            >
              <Button.Label>{labels.back}</Button.Label>
            </Button>
            <View className="flex-row items-center gap-2">
              <Button accessibilityLabel={labels.later} size="sm" variant="ghost" onPress={later}>
                <Button.Label>{labels.later}</Button.Label>
              </Button>
              <Button
                accessibilityLabel={last ? labels.done : labels.next}
                isDisabled={waiting}
                size="sm"
                onPress={() => dispatch({ type: "next" })}
              >
                <Button.Label>{last ? labels.done : labels.next}</Button.Label>
              </Button>
            </View>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** The player's labels from the catalogue. */
export function useGuideLabels(): GuideLabels {
  const { t } = useI18n();
  return useMemo(
    () => ({
      back: t("mobile.guides.back"),
      next: t("mobile.guides.next"),
      done: t("mobile.guides.done"),
      later: t("mobile.guides.later"),
      progress: (n: number, total: number) => t("mobile.guides.progress", { n, total }),
    }),
    [t],
  );
}
