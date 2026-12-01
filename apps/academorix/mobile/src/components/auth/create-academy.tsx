import { useSignupAvailability } from "@academorix/api/react";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { ExternalLink } from "lucide-react-native";
import { useRef } from "react";
import { AppState, Platform, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { consoleSignupUrl } from "@/src/functions/console-url.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useT } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/**
 * Resolves the next time the app comes back to the foreground. Android's Custom Tab answers
 * `openBrowserAsync` as soon as it opens (iOS answers when the sheet closes), so "back in the app"
 * there is the app turning active again.
 */
function nextForeground(): { promise: Promise<void>; cancel: () => void } {
  let cancel = () => {};
  const promise = new Promise<void>((resolve) => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      sub.remove();
      resolve();
    });
    cancel = () => sub.remove();
  });
  return { promise, cancel };
}

/**
 * "Create your academy": opens the console's sign-up in the in-app browser (SFSafariViewController /
 * Custom Tabs) until native onboarding exists. Shown only while the server says sign-up is open
 * (`useSignupAvailability`, invite-only answers `open: false`); the app never decides it itself.
 * Back in the app, a toast says what to do next: there is no automatic sign-in.
 */
export function CreateAcademy({
  layout,
  testID,
}: {
  /** `welcome`: one ghost button. `signIn`: a "New to Academorix?" line above it. */
  layout: "welcome" | "signIn";
  testID: string;
}) {
  const t = useT();
  const { toast } = useToast();
  const availability = useSignupAvailability();
  // One browser at a time: a second tap while it is open does nothing (no double toast).
  const opening = useRef(false);
  const url = consoleSignupUrl();
  if (availability.data?.open !== true || !url) return null;

  const label = t("mobile.createAcademy.button");
  const open = async () => {
    if (opening.current) return;
    opening.current = true;
    void Haptics.selectionAsync();
    const back = Platform.OS === "android" ? nextForeground() : null;
    try {
      await WebBrowser.openBrowserAsync(url);
      if (back) await back.promise;
    } catch {
      back?.cancel();
      return;
    } finally {
      opening.current = false;
    }
    toast.show({ variant: "default", label: t("mobile.createAcademy.returned") });
  };

  const button = (
    <Button
      variant="ghost"
      size={layout === "welcome" ? "sm" : "md"}
      testID={testID}
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityHint={t("mobile.createAcademy.hint")}
      onPress={() => void open()}
    >
      <Button.Label className="font-body-semibold">{label}</Button.Label>
      {/* Opens a browser window: the new-tab mark (apps/academorix/help/src/internal/standards/ui.md). */}
      <Icon as={ExternalLink} mirror size={16} />
    </Button>
  );

  if (layout === "welcome") return button;
  return (
    <View className="items-center gap-1 pt-2">
      <Text className="font-body text-sm text-muted">{t("mobile.createAcademy.prompt")}</Text>
      {button}
    </View>
  );
}
