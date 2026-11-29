import { Button, Dialog, TextArea } from "heroui-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Android fallback for `Alert.prompt` (iOS-only): a HeroUI `Dialog` with a required free-text
 * reason. The strings are resolved here, outside the dialog's portal, because the portal host
 * sits above the app's i18n provider.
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
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- closing the prompt clears the typed reason so the next one starts empty
    if (!open) setReason("");
  }, [open]);
  const reasonLabel = t("mobile.ui.reason.label");

  return (
    <Dialog isOpen={open} onOpenChange={(next) => (next ? undefined : onCancel())}>
      <Dialog.Portal>
        <Dialog.Overlay />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <Dialog.Content className="gap-4">
            <View className="gap-1">
              <Dialog.Title className="font-heading-semibold text-lg">{title}</Dialog.Title>
              <Dialog.Description className="font-body text-sm">{message}</Dialog.Description>
            </View>
            <TextArea
              accessibilityLabel={reasonLabel}
              value={reason}
              onChangeText={setReason}
              placeholder={reasonLabel}
              autoFocus
              numberOfLines={3}
              className="font-body"
            />
            <View className="flex-row gap-3">
              <Button variant="secondary" className="flex-1" onPress={onCancel}>
                <Button.Label className="font-body-semibold">
                  {t("mobile.ui.reason.keep")}
                </Button.Label>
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
          </Dialog.Content>
        </KeyboardAvoidingView>
      </Dialog.Portal>
    </Dialog>
  );
}
