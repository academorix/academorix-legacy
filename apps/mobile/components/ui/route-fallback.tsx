import type { ErrorBoundaryProps } from "expo-router";
import { useRouter } from "expo-router";
import { Button } from "heroui-native";
import { LockKeyhole, SearchX, TriangleAlert } from "lucide-react-native";
import { useEffect } from "react";
import { View } from "react-native";

import { reportError } from "@/lib/error-reporting";
import { useT } from "@/lib/i18n";

import { Empty } from "./empty";

/** Back when there is a screen to go back to (a push tap in the app), else the member's home. */
function useLeave() {
  const router = useRouter();
  const t = useT();
  const back = router.canGoBack();
  return {
    label: back ? t("mobile.routeFallback.back") : t("mobile.routeFallback.home"),
    leave: () => (back ? router.back() : router.replace("/")),
  };
}

/**
 * An unknown link (`+not-found`, MOB-035) or a route the member's role can't open
 * (`/no-access`, MOB-033): plain words and a way out, never the router's developer page.
 */
export function RouteFallback({ kind }: { kind: "notFound" | "noAccess" }) {
  const t = useT();
  const { label, leave } = useLeave();
  return (
    <View className="flex-1 bg-background">
      <Empty
        testID={kind === "notFound" ? "route.notFound" : "route.noAccess"}
        icon={kind === "notFound" ? SearchX : LockKeyhole}
        title={t(`mobile.routeFallback.${kind}.title`)}
        description={t(`mobile.routeFallback.${kind}.description`)}
        actionLabel={label}
        actionTestID="route.leave"
        onAction={leave}
      />
    </View>
  );
}

/**
 * What a screen shows when it throws while rendering (MOB-018): the root stack hands it to
 * every route (`unstable_screenErrorBoundary`), so one bad link or server shape breaks one
 * screen instead of closing the app. The error goes to Sentry; the member gets Try again and
 * a way out.
 */
export function ScreenError({ error, retry }: ErrorBoundaryProps) {
  const t = useT();
  const { label, leave } = useLeave();
  useEffect(() => reportError(error, { area: "screen-render" }), [error]);
  return (
    <View
      testID="state.crash"
      className="flex-1 items-center bg-background"
      accessibilityRole="alert"
    >
      <Empty
        icon={TriangleAlert}
        title={t("mobile.routeFallback.crash.title")}
        description={t("mobile.routeFallback.crash.description")}
        actionLabel={t("mobile.queryState.retry")}
        actionTestID="state.retry"
        onAction={() => void retry()}
      />
      <View className="pb-16">
        <Button variant="ghost" onPress={leave}>
          <Button.Label className="font-body-semibold">{label}</Button.Label>
        </Button>
      </View>
    </View>
  );
}
