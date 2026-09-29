import { BottomSheet, Button, TextArea, useBottomSheetAwareHandlers } from "heroui-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { useI18n } from "@/lib/i18n";

/**
 * Asks for a short reason (e.g. cancelling a confirmed RSVP). Used where
 * `Alert.prompt` isn't available (Android); iOS uses the native prompt.
 *
 * Strings are resolved here, outside the portal: HeroUI's portal host sits above the app's
 * i18n provider.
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
  const { t } = useI18n();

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
            <ReasonField
              value={reason}
              onChangeText={setReason}
              placeholder={t("mobile.ui.reason.sharedPlaceholder")}
              label={t("mobile.ui.reason.label")}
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

/** The reason field, keyboard-aware: rendered inside the sheet so the sheet lifts above the keyboard. */
function ReasonField({
  value,
  onChangeText,
  placeholder,
  label,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  label: string;
}) {
  const { onFocus, onBlur } = useBottomSheetAwareHandlers();
  return (
    <TextArea
      value={value}
      onChangeText={onChangeText}
      onFocus={onFocus}
      onBlur={onBlur}
      placeholder={placeholder}
      accessibilityLabel={label}
      numberOfLines={3}
      autoFocus
      className="font-body"
    />
  );
}
