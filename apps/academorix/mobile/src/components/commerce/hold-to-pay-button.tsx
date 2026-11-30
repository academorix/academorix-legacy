import { ProgressButton } from "heroui-native-pro";

import * as Haptics from "@/src/functions/haptics.function";

/**
 * Press-and-hold pay control (pilot, row 4.34). Holding fills the button; at the end
 * `onConfirm` runs once and the button resets itself so a declined biometric or a failed
 * payment can be retried. Shown by `canHoldToPay` only: never with a screen reader or
 * Reduce Motion. The spoken label names the amount and the hint says to hold.
 */
export function HoldToPayButton({
  label,
  hint,
  disabled,
  onConfirm,
}: {
  label: string;
  /** Spoken hint, e.g. "Press and hold to pay". */
  hint: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  return (
    <ProgressButton
      variant="accent"
      isDisabled={disabled}
      autoReset
      autoResetDelay={400}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      testID="pay.hold"
      onComplete={() => {
        // A firm tap, not "success": biometrics and the payment still run after the hold.
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onConfirm();
      }}
    >
      <ProgressButton.Label>{label}</ProgressButton.Label>
      <ProgressButton.Overlay>
        <ProgressButton.MaskLabel>{label}</ProgressButton.MaskLabel>
      </ProgressButton.Overlay>
    </ProgressButton>
  );
}
