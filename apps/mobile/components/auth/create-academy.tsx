import { useSignupAvailability } from "@academorix/api/react";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { AppState, Platform, Text, View } from "react-native";

import { consoleSignupUrl } from "@/lib/console-url";
import * as Haptics from "@/lib/haptics";
import { useT } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/**
 * Resolves the next time the app comes back to the foreground. Android's Custom Tab answers
 * `openBrowserAsync` as soon as it opens (iOS answers when the sheet closes), so "back in the app"
 * there is the app turning active again.
 */
function nextForeground(): Promise<void> {
  return new Promise((resolve) => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      sub.remove();
      resolve();
    });
  });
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
  const url = consoleSignupUrl();
  if (availability.data?.open !== true || !url) return null;

  const label = t("mobile.createAcademy.button");
  const open = async () => {
    void Haptics.selectionAsync();
    try {
      const back = Platform.OS === "android" ? nextForeground() : null;
      await WebBrowser.openBrowserAsync(url);
      if (back) await back;
    } catch {
      return;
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
