import { Button } from "heroui-native";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";

/**
 * Android fallback for `Alert.prompt` (iOS-only): a small centred dialog with a
 * required free-text reason.
 */
export function ReasonPrompt({
  open,
  title,
  message,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1 items-center justify-center bg-black/50 px-6"
      >
        <Pressable accessibilityLabel="Dismiss" className="absolute inset-0" onPress={onCancel} />
        <View className="w-full gap-4 rounded-md bg-overlay p-5">
          <View className="gap-1">
            <Text
              accessibilityRole="header"
              className="font-heading-semibold text-lg text-overlay-foreground"
            >
              {title}
            </Text>
            <Text className="font-body text-sm text-muted">{message}</Text>
          </View>
          <TextInput
            accessibilityLabel="Reason"
            value={reason}
            onChangeText={setReason}
            placeholder="Reason"
            autoFocus
            multiline
            className="min-h-20 rounded-lg border border-field-border bg-field-background px-3 py-2.5 font-body text-base text-field-foreground"
          />
          <View className="flex-row gap-3">
            <Button variant="secondary" className="flex-1" onPress={onCancel}>
              <Button.Label className="font-body-semibold">Keep</Button.Label>
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              isDisabled={!reason.trim()}
              onPress={() => onConfirm(reason.trim())}
            >
              <Button.Label className="font-body-semibold">{confirmLabel}</Button.Label>
            </Button>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
