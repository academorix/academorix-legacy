import { InputOTP } from "heroui-native";
import { CircleAlert } from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { EASE, MOTION_MS, RISE, SPRINGS, motionMs } from "@/src/constants/motion-tokens.constant";

import {
  announcement,
  cellClass,
  clampLength,
  cleanDigits,
  displayDelays,
  plan,
  shakeFrames,
  spokenDigits,
  waveDelays,
  type Arrival,
  type CodeStatus,
} from "./code-field-logic";
import { Icon } from "./icon";
import { SuccessTick } from "./success-tick";

/*
 * The one code field (replaces the kit's `mk-otp`; ui.md 5g "Every code field moves"). `CodeField` is a
 * typed code on HeroUI Native `InputOTP`: digits only, Latin in every language and laid out left to right
 * even in Arabic. A whole code that arrives at once (paste, SMS autofill) shows its digits 90 ms apart with
 * the caret in the next empty cell; a right code runs one wave across the cells and then draws a tick; a
 * wrong one shakes once and shows an icon and text (never colour alone) and an error haptic. `CodeDisplay`
 * is a code that is shown (pickup, order, pass): its characters arrive once, 90 ms apart. Reduced motion
 * shows the settled state at once; the icon, the text and the haptic stay.
 *
 * The pure choices (clamping, which digits show, delays, shake keyframes, what is announced) live in
 * `code-field-logic.ts` and are pinned by `code-field.test.ts`.
 */
const SHAKE_EASE = Easing.bezier(...EASE.press);

/** iOS has no live region: say it. Android reads the live region under the field, so it is not said twice. */
const announce = (text: string) => {
  if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
};

/** One cell's wrapper: a small pop of its own in the success wave, after `delayMs`. Transform only. */
function WaveCell({
  playing,
  delayMs,
  children,
}: {
  playing: boolean;
  delayMs: number;
  children: ReactNode;
}) {
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!playing) {
      cancelAnimation(scale);
      scale.set(1);
      return;
    }
    scale.set(
      withDelay(delayMs, withSequence(withSpring(1.12, SPRINGS.pop), withSpring(1, SPRINGS.pop))),
    );
  }, [playing, delayMs, scale]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

export function CodeField({
  value,
  onChange,
  length,
  status = "idle",
  errorMessage,
  label,
  onComplete,
  autoFocus,
  disabled,
  calm = false,
  testID,
}: {
  /** The code so far (digits). Anything else in it is dropped. */
  value: string;
  onChange: (code: string) => void;
  /** Digits in the code, 4 to 8 (clamped). */
  length?: number;
  /**
   * `success` runs the wave and the tick; `error` shakes once. Put it back to `idle` when the code
   * changes, so the next wrong code shakes again.
   */
  status?: CodeStatus;
  /** Shown under the field with an icon when `status` is `error`; the default is "That code is not right". */
  errorMessage?: string;
  /** The field's accessible name; the default is "Code". */
  label?: string;
  /** Once every digit is in (after the last one has arrived). */
  onComplete?: (code: string) => void;
  autoFocus?: boolean;
  disabled?: boolean;
  /**
   * Safeguarding, medical, incident, security and deletion screens: no stagger, wave or shake. The
   * words, the icon, the haptic and the success tick stay.
   */
  calm?: boolean;
  testID?: string;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion() || calm;
  const total = clampLength(length);
  const code = cleanDigits(value, total);
  const name = label ?? t("mobile.kit.code.name");

  // How many digits show. A typed digit or a delete shows at once; a whole code arriving together is
  // revealed one digit every DIGIT_STAGGER_MS. Adjusted while rendering (not in an effect), so a pasted
  // code never flashes in whole for a frame before the stagger starts.
  const [seen, setSeen] = useState(code);
  const [revealed, setRevealed] = useState(code.length);
  const [arrival, setArrival] = useState<Arrival>({ startAt: code.length, steps: [] });
  const shownLength = Math.min(revealed, code.length);
  if (code !== seen) {
    const next = plan(shownLength, code.length, reduced);
    setSeen(code);
    setRevealed(next.startAt);
    setArrival(next);
  }
  useEffect(() => {
    const timers = arrival.steps.map((step) =>
      setTimeout(() => setRevealed(step.count), step.delayMs),
    );
    return () => timers.forEach(clearTimeout);
  }, [arrival]);
  const shown = code.slice(0, shownLength);

  // onComplete waits for the last digit to show, and fires once per code.
  // A code that is already complete when the field mounts (a restored one) is not submitted for the user.
  const done = useRef<string | null>(code.length === total ? code : null);
  useEffect(() => {
    if (shown.length === total) {
      if (done.current !== shown) {
        done.current = shown;
        onComplete?.(shown);
      }
    } else {
      done.current = null;
    }
  }, [shown, total, onComplete]);

  // Error: one shake (transform only), the haptic, and the message read out. Success: the haptic and
  // "Code accepted" read out. Both run when `status` changes, not on every render.
  const shake = useSharedValue(0);
  const message = errorMessage ?? t("mobile.kit.code.wrong");
  const accepted = t("mobile.kit.code.accepted");
  useEffect(() => {
    if (status === "error") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const frames = shakeFrames(reduced);
      if (frames.length > 0) {
        shake.set(
          withSequence(
            ...frames.map((f) => withTiming(f.to, { duration: f.ms, easing: SHAKE_EASE })),
          ),
        );
      }
      announce(message);
    } else if (status === "success") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      announce(accepted);
    } else {
      cancelAnimation(shake);
      shake.set(0);
    }
    // Only a change of status plays it; the texts are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));

  // The tick draws after the wave has passed the last cell.
  const [tick, setTick] = useState(false);
  useEffect(() => {
    if (status !== "success") {
      setTick(false);
      return;
    }
    const wave = waveDelays(total, reduced);
    const ms = (wave[wave.length - 1] ?? 0) + motionMs(MOTION_MS.sprint, reduced);
    const timer = setTimeout(() => setTick(true), ms);
    return () => clearTimeout(timer);
  }, [status, total, reduced]);

  const entered = announcement("idle", shown.length, total);
  const waves = waveDelays(total, reduced);

  return (
    <View className="gap-3" testID={testID}>
      <Animated.View style={shakeStyle}>
        {/* The code is Latin digits left to right in every language. */}
        <View style={{ direction: "ltr", alignItems: "center" }}>
          <InputOTP
            maxLength={total}
            value={shown}
            onChange={(text) => {
              // A pasted code is still arriving: typing then would cut it short.
              if (shown.length < code.length) return;
              const next = cleanDigits(text, total);
              if (next !== code) onChange(next);
            }}
            pasteTransformer={(text) => cleanDigits(text, total)}
            isDisabled={disabled}
            isInvalid={status === "error"}
            animation={reduced ? "disable-all" : undefined}
            textInputProps={{
              autoFocus,
              autoComplete: "one-time-code",
              textContentType: "oneTimeCode",
              accessibilityLabel: name,
              // The package's hint is English text; the label and the value say it in the app's language.
              accessibilityHint: undefined,
              accessibilityValue: { text: t(entered.key, entered.values) },
              testID: testID ? `${testID}-input` : undefined,
            }}
          >
            <InputOTP.Group>
              {({ slots }) =>
                slots.map((slot) => (
                  <WaveCell
                    key={slot.index}
                    playing={status === "success" && !reduced}
                    delayMs={waves[slot.index] ?? 0}
                  >
                    <InputOTP.Slot index={slot.index} className={cellClass(total)} />
                  </WaveCell>
                ))
              }
            </InputOTP.Group>
          </InputOTP>
        </View>
      </Animated.View>

      {status === "error" ? (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLabel={message}
          accessibilityLiveRegion="polite"
          className="flex-row items-center justify-center gap-2"
          testID={testID ? `${testID}-error` : undefined}
        >
          <Icon as={CircleAlert} size={16} color="danger" />
          <Text
            className="shrink font-body text-sm text-danger"
            maxFontSizeMultiplier={1.4}
            importantForAccessibility="no"
          >
            {message}
          </Text>
        </View>
      ) : null}

      {status === "success" ? (
        <View
          accessible
          accessibilityLabel={accepted}
          accessibilityLiveRegion="polite"
          className="min-h-6 flex-row items-center justify-center gap-2"
          testID={testID ? `${testID}-success` : undefined}
        >
          {tick ? <SuccessTick size={24} /> : null}
          <Text
            className="font-body-semibold text-sm text-success"
            maxFontSizeMultiplier={1.4}
            importantForAccessibility="no"
          >
            {accepted}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** One character of a shown code: it arrives after `delayMs` (opacity and a small rise only). */
function DisplayCell({
  char,
  delayMs,
  reduced,
}: {
  char: string;
  delayMs: number;
  reduced: boolean;
}) {
  const arrive = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(arrive);
      arrive.set(1);
      return;
    }
    arrive.set(withDelay(delayMs, withSpring(1, SPRINGS.arrive)));
    // Arrives once, on mount; a later change of `reduced` settles it above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, arrive.get()),
    transform: [{ translateY: (1 - arrive.get()) * RISE.translateY }],
  }));

  return (
    <Animated.View
      style={style}
      className="h-12 w-10 items-center justify-center rounded-lg border border-separator bg-surface"
    >
      <Text
        selectable
        className="font-mono text-2xl text-foreground"
        style={{ fontVariant: ["tabular-nums"], includeFontPadding: false }}
        maxFontSizeMultiplier={1.4}
      >
        {char}
      </Text>
    </Animated.View>
  );
}

/**
 * A code that is shown, not typed (a pickup code, an order code, a pass code): each character in its own
 * cell, arriving once on mount 90 ms apart. Read out digit by digit with its label. The code is not secret
 * from its owner, but it never goes into a `testID` or a log.
 */
export function CodeDisplay({
  code,
  label,
  calm = false,
  asOne = false,
  testID,
}: {
  code: string;
  /** What the code is ("Pickup code"), read before the digits. */
  label: string;
  /** Calm screens (a pickup code is one): the characters are there at once, nothing arrives. */
  calm?: boolean;
  /**
   * The code is shown as one selectable piece (a long press selects and copies all of it), not one cell
   * per character. For a handle the person keeps and has to quote later, such as a case reference.
   */
  asOne?: boolean;
  testID?: string;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion() || calm;
  const delays = displayDelays(code.length, reduced);

  if (asOne) {
    return (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={t("mobile.kit.code.shown", { label, digits: spokenDigits(code) })}
        testID={testID}
        // A code is Latin characters left to right in every language.
        style={{ direction: "ltr" }}
        className="rounded-lg border border-separator bg-surface px-4 py-3"
      >
        <Text
          selectable
          className="text-center font-mono text-2xl text-foreground"
          style={{ fontVariant: ["tabular-nums"], includeFontPadding: false }}
          maxFontSizeMultiplier={1.4}
        >
          {code}
        </Text>
      </View>
    );
  }

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={t("mobile.kit.code.shown", { label, digits: spokenDigits(code) })}
      testID={testID}
      // A code is Latin characters left to right in every language; long ones wrap.
      style={{ direction: "ltr", flexDirection: "row", flexWrap: "wrap", gap: 8 }}
    >
      {code.split("").map((char, i) => (
        // The position is the cell's identity: the same character can repeat.
        // eslint-disable-next-line react/no-array-index-key
        <DisplayCell key={i} char={char} delayMs={delays[i] ?? 0} reduced={reduced} />
      ))}
    </View>
  );
}
