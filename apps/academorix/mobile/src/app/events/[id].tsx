import { useEvent } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";

import { EventPicture } from "@/src/components/event-card-picture/event-card-picture";
import { EventDetailBody, eventKindTitle } from "@/src/components/event/event-detail";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";

/** Event detail for every persona. The body lives in components/event/event-detail (shared with the tablet pane). */
export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const query = useEvent(id as Id<"event">);

  return (
    <>
      <Stack.Screen options={{ title: query.data ? eventKindTitle(t, query.data) : "" }} />
      <QueryState query={query} title={t("mobile.queryState.title.session")}>
        {(d) => (
          <Screen onRefresh={() => query.refetch()}>
            <EventPicture detail={d} />
            <EventDetailBody detail={d} />
          </Screen>
        )}
      </QueryState>
    </>
  );
}
