import { useSafetyAthleteName } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { queryView } from "@/src/components/ui/query-view";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The child a safety report (concern, incident) is about, when the screen was opened for one
 * child and not from a session: the safety read (first name, last initial), which works while the
 * academy is suspended. While it loads: a placeholder; when it can't be read: a line that says so
 * (and "Try again" unless the answer was "not yours to see"), never an endless placeholder.
 */
export function KnownAthlete({ athleteId }: { athleteId: Id<"athlete"> }) {
  const { t } = useI18n();
  const q = useSafetyAthleteName(athleteId);
  const view = queryView(q, useIsOnline());
  if (view === "data" && q.data)
    return (
      <Text className="px-1 font-body-semibold text-base text-foreground">
        {`${q.data.firstName} ${q.data.lastInitial}${q.data.lastInitial ? "." : ""}`}
      </Text>
    );
  if (view === "loading")
    return (
      <Text
        className="px-1 font-body-semibold text-base text-muted"
        accessibilityLabel={t("mobile.safety.athleteName.loading")}
      >
        …
      </Text>
    );
  const retry = view !== "notFound" && view !== "notAvailable";
  return (
    <View className="gap-2 px-1" accessibilityLiveRegion="polite">
      <Text className="font-body text-sm text-muted">
        {view === "offline"
          ? t("mobile.safety.athleteName.offline")
          : retry
            ? t("mobile.safety.athleteName.error")
            : t("mobile.safety.athleteName.notShown")}
      </Text>
      {retry ? (
        <Button
          testID="safety.athleteName.retry"
          size="sm"
          variant="secondary"
          className="min-h-11 self-start"
          onPress={() => void q.refetch()}
          accessibilityLabel={t("mobile.safety.athleteName.retryA11y")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.safety.athleteName.retry")}
          </Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
