import { BottomSheet, Button, TextArea } from "heroui-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

/**
 * Asks for a short reason (e.g. cancelling a confirmed RSVP). Used where
 * `Alert.prompt` isn't available (Android); iOS uses the native prompt.
 */
export function ReasonSheet({
  isOpen,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onSubmit,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel: string;
  onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (!isOpen) setReason("");
  }, [isOpen]);
  const valid = reason.trim().length > 0;

  return (
    <BottomSheet isOpen={isOpen} onOpenChange={onOpenChange}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay />
        <BottomSheet.Content keyboardBehavior="interactive" keyboardBlurBehavior="restore">
          <View className="gap-4 pb-6">
            <View className="flex-row items-center justify-between">
              <BottomSheet.Title className="font-heading-semibold text-xl">
                {title}
              </BottomSheet.Title>
              <BottomSheet.Close />
            </View>
            {description ? (
              <Text className="font-body text-sm text-muted">{description}</Text>
            ) : null}
            <TextArea
              value={reason}
              onChangeText={setReason}
              placeholder="Reason (shared with the coaches)"
              accessibilityLabel="Reason"
              numberOfLines={3}
              autoFocus
              className="font-body"
            />
            <Button
              variant="danger"
              isDisabled={!valid}
              accessibilityLabel={confirmLabel}
              onPress={() => {
                onSubmit(reason.trim());
                onOpenChange(false);
              }}
            >
              <Button.Label className="font-body-semibold">{confirmLabel}</Button.Label>
            </Button>
          </View>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
