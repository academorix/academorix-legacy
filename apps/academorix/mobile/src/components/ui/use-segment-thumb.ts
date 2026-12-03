import { useCallback, useEffect, useRef } from "react";
import { I18nManager, type LayoutChangeEvent } from "react-native";
import { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { useReducedMotion } from "@/src/components/motion/motion";

import {
  INDICATOR_BEZIER,
  INDICATOR_MS,
  thumbJumps,
  thumbTranslate,
} from "./segmented-control-model";

/*
 * The raised thumb of the phone's SegmentedControl (ui.md 5g.17; Stackra's `use-segment-thumb`):
 * every segment reports its layout, the track reports its width, and the thumb slides to the chosen
 * segment's place and width in 0.22 s on the indicator curve. Its first placement and reduced motion
 * (the member's setting first, then the device's: `@/src/components/motion/motion`) move it at
 * once; nothing else on the control moves. Placed from the logical start, so it slides the right way
 * in Arabic (`thumbTranslate`).
 */

const SLIDE = Object.freeze({
  duration: INDICATOR_MS,
  easing: Easing.bezier(...INDICATOR_BEZIER),
});

export function useSegmentThumb(selectedKey: string | undefined) {
  const isReduced = useReducedMotion();
  const layouts = useRef(new Map<string, { x: number; width: number }>());
  const trackWidth = useRef(0);
  const isPlaced = useRef(false);
  const x = useSharedValue(0);
  const width = useSharedValue(0);

  const place = useCallback(
    (key: string | undefined) => {
      const layout = key === undefined ? undefined : layouts.current.get(key);
      if (!layout || trackWidth.current === 0) return;
      const to = thumbTranslate({
        x: layout.x,
        width: layout.width,
        trackWidth: trackWidth.current,
        isRTL: I18nManager.isRTL,
      });
      const jump = thumbJumps({ isPlaced: isPlaced.current, isReduced });
      x.set(jump ? to : withTiming(to, SLIDE));
      width.set(jump ? layout.width : withTiming(layout.width, SLIDE));
      isPlaced.current = true;
    },
    [isReduced, x, width],
  );

  useEffect(() => place(selectedKey), [selectedKey, place]);

  const onTrackLayout = useCallback(
    (event: LayoutChangeEvent) => {
      trackWidth.current = event.nativeEvent.layout.width;
      place(selectedKey);
    },
    [selectedKey, place],
  );

  const onSegmentLayout = useCallback(
    (key: string, event: LayoutChangeEvent) => {
      const { x: left, width: wide } = event.nativeEvent.layout;
      layouts.current.set(key, { x: left, width: wide });
      if (key === selectedKey) place(key);
    },
    [selectedKey, place],
  );

  const thumbStyle = useAnimatedStyle(() => ({
    width: width.get(),
    transform: [{ translateX: x.get() }],
  }));

  return { thumbStyle, onTrackLayout, onSegmentLayout };
}
