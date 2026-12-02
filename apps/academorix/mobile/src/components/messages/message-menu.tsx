/*
 * The long-press menu of a conversation, a message and an inbox row: the native action sheet on iOS,
 * a HeroUI dialog with one button per action on Android (an `Alert` takes three buttons at most and
 * a message can offer five). Render `element` once in the screen. Which options a row carries is the
 * caller's: it comes from the flags the server sent (`canEdit`, `canHide`, `canReport` ...), nothing
 * is decided here.
 */
import { Button, Dialog } from "heroui-native";
import { useCallback, useState, type ReactElement } from "react";
import { ActionSheetIOS, Platform, View } from "react-native";

import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

export interface MessageMenuOption {
  key: string;
  label: string;
  /** Said to assistive tech instead of the label (an emoji reads as its own name). */
  accessibilityLabel?: string;
  destructive?: boolean;
  /** Not usable now (offline): shown, but choosing it only says why. */
  disabled?: boolean;
  run: () => void;
}

export function useMessageMenu(): {
  open: (title: string, options: readonly MessageMenuOption[]) => void;
  element: ReactElement | null;
} {
  const { t } = useI18n();
  const { toast } = useToast();
  const [state, setState] = useState<{
    title: string;
    options: readonly MessageMenuOption[];
  } | null>(null);
  const open = useCallback(
    (title: string, options: readonly MessageMenuOption[]) => {
      if (!options.length) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (Platform.OS === "ios") {
        ActionSheetIOS.showActionSheetWithOptions(
          {
            title,
            options: [...options.map((o) => o.label), t("mobile.messages.cancel")],
            cancelButtonIndex: options.length,
            destructiveButtonIndex: options.flatMap((o, i) => (o.destructive ? [i] : [])),
          },
          (i) => {
            if (i >= options.length) return;
            const picked = options[i]!;
            if (picked.disabled) toast.show({ label: t("mobile.offline.needsConnection") });
            else picked.run();
          },
        );
      } else setState({ title, options });
    },
    [t, toast],
  );
  const element =
    Platform.OS === "ios" ? null : (
      <Dialog isOpen={!!state} onOpenChange={(next) => (next ? undefined : setState(null))}>
        <Dialog.Portal>
          <Dialog.Overlay />
          <Dialog.Content className="gap-3">
            <Dialog.Title className="font-heading-semibold text-lg">{state?.title}</Dialog.Title>
            <View className="gap-2">
              {state?.options.map((o) => (
                <Button
                  key={o.key}
                  variant={o.destructive ? "danger-soft" : "secondary"}
                  className="min-h-11"
                  testID={`messages.menu.${o.key}`}
                  accessibilityLabel={o.accessibilityLabel ?? o.label}
                  {...(o.disabled
                    ? { accessibilityHint: t("mobile.offline.needsConnection") }
                    : {})}
                  isDisabled={o.disabled === true}
                  onPress={() => {
                    setState(null);
                    o.run();
                  }}
                >
                  <Button.Label className="font-body-semibold">{o.label}</Button.Label>
                </Button>
              ))}
              <Button
                variant="ghost"
                className="min-h-11"
                testID="messages.menu.close"
                accessibilityLabel={t("mobile.messages.menu.cancel")}
                onPress={() => setState(null)}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.messages.cancel")}
                </Button.Label>
              </Button>
            </View>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog>
    );
  return { open, element };
}
