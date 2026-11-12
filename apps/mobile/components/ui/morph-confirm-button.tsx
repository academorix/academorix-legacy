import { Button } from "heroui-native";
import { MorphButton, useMorphButton, type MorphButtonDirection } from "heroui-native-pro";
import { Text, View } from "react-native";

import * as Haptics from "@/lib/haptics";
import { useReducedMotion } from "@/lib/motion";

/**
 * A button that morphs into its own confirmation panel instead of raising an alert: the
 * collapsed face is the action (label in the danger or neutral colour), the panel says what
 * will happen and offers "keep" and the real action. Used for the actions that undo something
 * (cancel a booking, withdraw an RSVP, remove a card). Built on HeroUI Pro `MorphButton`,
 * so its 8 directions mirror under RTL; Reduce Motion turns the spring off.
 *
 * The collapsed face and both panel buttons have their own spoken labels and test ids
 * (`<testID>`, `<testID>.keep`, `<testID>.confirm`); the panel states what is being asked in
 * words, so the choice is never carried by colour alone.
 */
export function MorphConfirmButton({
  label,
  prompt,
  confirmLabel,
  keepLabel,
  onConfirm,
  accessibilityLabel,
  testID,
  tone = "danger",
  direction = "top",
  isDisabled = false,
  className,
}: {
  /** The collapsed face, e.g. "Cancel booking". */
  label: string;
  /** What confirming does, in a sentence (shown in the panel). */
  prompt: string;
  confirmLabel: string;
  keepLabel: string;
  onConfirm: () => void;
  /** Spoken label of the collapsed face; defaults to `label`. */
  accessibilityLabel?: string;
  testID: string;
  tone?: "danger" | "neutral";
  direction?: MorphButtonDirection;
  isDisabled?: boolean;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <MorphButton
      variant="secondary"
      direction={direction}
      isDisabled={isDisabled}
      className={className}
      animation={reduceMotion ? "disable-all" : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      onOpenChange={() => void Haptics.selectionAsync()}
    >
      <MorphButton.CollapsedContent className="min-h-11 items-center justify-center px-4 py-2.5">
        <Text
          className={`font-body-semibold text-sm ${tone === "danger" ? "text-danger" : "text-foreground"}`}
        >
          {label}
        </Text>
      </MorphButton.CollapsedContent>
      <MorphButton.ExpandedContent className="w-72 gap-3 p-4">
        <Panel
          prompt={prompt}
          confirmLabel={confirmLabel}
          keepLabel={keepLabel}
          onConfirm={onConfirm}
          tone={tone}
          testID={testID}
        />
      </MorphButton.ExpandedContent>
    </MorphButton>
  );
}

function Panel({
  prompt,
  confirmLabel,
  keepLabel,
  onConfirm,
  tone,
  testID,
}: {
  prompt: string;
  confirmLabel: string;
  keepLabel: string;
  onConfirm: () => void;
  tone: "danger" | "neutral";
  testID: string;
}) {
  const { close } = useMorphButton();
  return (
    <>
      <Text className="font-body text-sm text-foreground" accessibilityRole="alert">
        {prompt}
      </Text>
      <View className="flex-row gap-2">
        <Button
          size="sm"
          variant="tertiary"
          className="flex-1"
          testID={`${testID}.keep`}
          accessibilityLabel={keepLabel}
          onPress={close}
        >
          <Button.Label className="font-body-semibold">{keepLabel}</Button.Label>
        </Button>
        <Button
          size="sm"
          variant={tone === "danger" ? "danger" : "primary"}
          className="flex-1"
          testID={`${testID}.confirm`}
          accessibilityLabel={confirmLabel}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            close();
            onConfirm();
          }}
        >
          <Button.Label className="font-body-semibold">{confirmLabel}</Button.Label>
        </Button>
      </View>
    </>
  );
}
