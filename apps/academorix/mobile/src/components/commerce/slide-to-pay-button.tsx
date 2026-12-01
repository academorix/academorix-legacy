import * as Haptics from "@/src/functions/haptics.function";
import { SlideButton } from "heroui-native-pro";
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useReducedMotion } from "@/src/components/motion/motion";

/** Whether a screen reader is on (a swipe-to-confirm can't be used with one). */
export function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setOn);
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", setOn);
    return () => sub.remove();
  }, []);
  return on;
}

/**
 * Slide-to-confirm pay control (pilot). Completing the slide runs `onConfirm` once; the slider
 * resets itself so a declined biometric or a failed payment can be retried. Reduce Motion
 * turns the animation off.
 */
export function SlideToPayButton({
  label,
  disabled,
  onConfirm,
}: {
  label: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <SlideButton
      variant="accent"
      isDisabled={disabled}
      autoReset
      autoResetDelay={400}
      animation={reduceMotion ? "disable-all" : undefined}
      accessibilityLabel={label}
      onComplete={() => {
        // A firm tap, not "success": biometrics and the payment still run after the slide.
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onConfirm();
      }}
    >
      <SlideButton.UnderlayContent>
        <SlideButton.Label>{label}</SlideButton.Label>
      </SlideButton.UnderlayContent>
      <SlideButton.OverlayContent>
        <SlideButton.Label>{label}</SlideButton.Label>
      </SlideButton.OverlayContent>
      <SlideButton.Thumb />
    </SlideButton>
  );
}
