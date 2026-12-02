import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_MIRROR,
  AI_MARK_VIEWBOX,
  AI_MOTION,
  aiColours,
} from "@academorix/brand/ai-mark";
import { useEffect } from "react";
import { I18nManager, View } from "react-native";
import {
  cancelAnimation,
  createAnimatedComponent,
  Easing,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, G, Rect } from "react-native-svg";
import { useUniwind } from "uniwind";

import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

const AnimatedRect = createAnimatedComponent(Rect);
const STREAK = AI_MOTION.streak;
const EASE = Easing.bezier(...STREAK.ease);
const RISE_MS = STREAK.durationMs * STREAK.peakAt;
const FALL_MS = STREAK.durationMs - RISE_MS;

/** The resolved AI colours of the current theme (react-native-svg has no CSS variables). */
export function useAiColours() {
  const { theme } = useUniwind();
  return aiColours(theme === "dark" ? "dark" : "light");
}

/**
 * The Academorix AI mark (`@academorix/brand/ai-mark`; rule in apps/academorix/docs/src/internal/standards/ui.md, "Academorix
 * AI"): three slanted speed bars trailing a ball, drawn with react-native-svg. The app's one
 * wrapper: no screen draws the mark itself, and no screen uses a stock sparkle for AI.
 *
 * - Colour: the AI ink of the theme (grass-volt on Paper, Volt on Night), never the academy accent.
 * - `working`: while a request runs the bars streak towards the ball one after another
 *   (`AI_MOTION.streak`, on the UI thread). The ball stays. Under reduced motion the mark is still;
 *   the words beside it carry the state.
 * - Mirrored in right-to-left layouts.
 * - Decorative by default (beside the word "AI" or an action's words). Pass `alone` when the mark
 *   is the only thing that says "AI": it is then an image named "Academorix AI".
 * - Size: at least 16 on its own; 12 only inline beside caption text.
 */
export function AiMark({
  size = 16,
  working = false,
  alone = false,
}: {
  size?: number;
  working?: boolean;
  alone?: boolean;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const ink = useAiColours().ink;
  const streaking = working && !reduced;
  const body = (
    <>
      <G transform={AI_MARK_LEAN}>
        {AI_MARK_BARS.map((bar, i) => (
          <StreakBar key={i} index={i} attrs={bar.attrs} fill={ink} streaking={streaking} />
        ))}
      </G>
      <Circle {...AI_MARK_BALL.attrs} fill={ink} />
    </>
  );
  return (
    <View
      {...(alone
        ? { accessible: true, accessibilityRole: "image", accessibilityLabel: t("mobile.ai.name") }
        : {
            accessibilityElementsHidden: true,
            importantForAccessibility: "no-hide-descendants",
          })}
      style={{ width: size, height: size }}
    >
      <Svg width={size} height={size} viewBox={AI_MARK_VIEWBOX}>
        {I18nManager.isRTL ? <G transform={AI_MARK_MIRROR}>{body}</G> : body}
      </Svg>
    </View>
  );
}

/**
 * One speed bar. At rest it is full length. Streaking, it grows from `fromScaleX` to full about
 * its end nearest the ball (the x moves with the width, so no transform origin is needed), peaks at
 * `peakAt` of the cycle and falls back; each bar starts `staggerMs` after the one above.
 */
function StreakBar({
  index,
  attrs,
  fill,
  streaking,
}: {
  index: number;
  attrs: Readonly<Record<string, number>>;
  fill: string;
  streaking: boolean;
}) {
  const { x = 0, y = 0, width = 0, height = 0, rx = 0 } = attrs;
  const p = useSharedValue(1);

  useEffect(() => {
    if (!streaking) {
      cancelAnimation(p);
      p.set(1);
      return;
    }
    p.set(
      withDelay(
        STREAK.staggerMs * index,
        withSequence(
          withTiming(0, { duration: 0 }),
          withRepeat(
            withSequence(
              withTiming(1, { duration: RISE_MS, easing: EASE }),
              withTiming(0, { duration: FALL_MS, easing: EASE }),
            ),
            -1,
            false,
          ),
        ),
      ),
    );
    return () => cancelAnimation(p);
  }, [streaking, index, p]);

  const animatedProps = useAnimatedProps(() => {
    const k = p.get();
    const w = width * (STREAK.fromScaleX + (1 - STREAK.fromScaleX) * k);
    return {
      x: x + width - w,
      width: w,
      opacity: STREAK.fromOpacity + (1 - STREAK.fromOpacity) * k,
    };
  });

  return (
    <AnimatedRect
      y={y}
      height={height}
      rx={rx}
      fill={fill}
      x={x}
      width={width}
      animatedProps={animatedProps}
    />
  );
}
