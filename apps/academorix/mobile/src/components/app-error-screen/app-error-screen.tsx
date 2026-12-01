import { useEffect } from "react";

import { MessageScreen } from "@/src/components/ui/message-screen";
import { reportError } from "@/src/functions/error-reporting.function";
import { useT } from "@/src/components/i18n/i18n";

/**
 * What the app shows when a screen throws and no route boundary below caught it (the root layout's
 * `ErrorBoundary`): the shared whole-screen message with the brand's error drawing, never Expo's red
 * developer screen or a blank one (apps/academorix/help/src/internal/standards/ui.md, "Full-page states always carry a brand
 * illustration"). "Try again" re-renders the app through the boundary's `retry`.
 *
 * It renders where the root layout's providers may be gone, so the root boundary wraps it in the
 * language and HeroUI providers itself; it reads nothing else (no session, query or tenant).
 */
export function AppErrorScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const t = useT();
  // A value-free context only (apps/academorix/help/src/internal/adr/0008-sentry-mobile-errors.md).
  useEffect(() => {
    reportError(error, { area: "root" });
  }, [error]);
  return (
    <MessageScreen
      shell="plain"
      rootTestID="appError.root"
      testID="state.appError"
      illustration="error"
      title={t("mobile.queryState.error.title")}
      description={t("mobile.queryState.error.server")}
      action={{
        label: t("mobile.queryState.retry"),
        testID: "state.appError.retry",
        onPress: () => void retry(),
      }}
    />
  );
}
