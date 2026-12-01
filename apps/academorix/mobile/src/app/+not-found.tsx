import { router } from "expo-router";

import { MessageScreen } from "@/src/components/ui/message-screen";
import { useT } from "@/src/components/i18n/i18n";

/**
 * An address the app has no screen for (a stale deep link, a typo in a shared link): the shared
 * whole-screen message with the brand illustration, never Expo's developer screen (apps/academorix/docs/src/internal/standards/ui.md,
 * "Full-page states always carry a brand illustration").
 */
export default function NotFoundScreen() {
  const t = useT();
  return (
    <MessageScreen
      shell="plain"
      rootTestID="notFound.root"
      testID="state.notFound"
      illustration="error"
      title={t("mobile.queryState.notFound.title")}
      description={t("mobile.queryState.notFound.description")}
      action={{
        label: t("mobile.queryState.back"),
        testID: "state.back",
        onPress: () => (router.canGoBack() ? router.back() : router.replace("/")),
      }}
    />
  );
}
