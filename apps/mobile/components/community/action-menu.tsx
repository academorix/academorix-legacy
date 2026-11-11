import { Button, Dialog } from "heroui-native";
import { useCallback, useState, type ReactElement } from "react";
import { ActionSheetIOS, Platform, View } from "react-native";

import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

export interface MenuOption {
  key: string;
  label: string;
  destructive?: boolean;
  run: () => void;
}

/**
 * The `•••` / long-press menu: the native action sheet on iOS, a HeroUI dialog with one button per
 * action on Android (an `Alert` takes three buttons at most). Render `element` once in the screen.
 */
export function useActionMenu(): {
  open: (title: string, options: readonly MenuOption[]) => void;
  element: ReactElement | null;
} {
  const { t } = useI18n();
  const [state, setState] = useState<{ title: string; options: readonly MenuOption[] } | null>(
    null,
  );
  const open = useCallback(
    (title: string, options: readonly MenuOption[]) => {
      if (!options.length) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (Platform.OS === "ios") {
        ActionSheetIOS.showActionSheetWithOptions(
          {
            title,
            options: [...options.map((o) => o.label), t("mobile.community.cancel")],
            cancelButtonIndex: options.length,
            destructiveButtonIndex: options.flatMap((o, i) => (o.destructive ? [i] : [])),
          },
          (i) => (i < options.length ? options[i]!.run() : undefined),
        );
      } else setState({ title, options });
    },
    [t],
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
                  testID={`community.menu.${o.key}`}
                  accessibilityLabel={o.label}
                  onPress={() => {
                    setState(null);
                    o.run();
                  }}
                >
                  <Button.Label className="font-body-semibold">{o.label}</Button.Label>
                </Button>
              ))}
              <Button variant="ghost" onPress={() => setState(null)}>
                <Button.Label className="font-body-semibold">
                  {t("mobile.community.cancel")}
                </Button.Label>
              </Button>
            </View>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog>
    );
  return { open, element };
}
