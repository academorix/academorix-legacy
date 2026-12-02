import { router, Stack } from "expo-router";
import { useI18n } from "@/src/components/i18n/i18n";
import { useQueue } from "@/src/components/queue-runtime/queue-runtime";
import { Empty } from "@/src/components/ui/empty";
import { Screen } from "@/src/components/ui/screen";
import { View } from "react-native";
import { ConflictRow } from "@/src/components/sync/conflict-row";
import type { QueueEntry } from "@/src/functions/mutation-queue.function";

function review(entry: QueueEntry) {
  const { payload } = entry;
  if (payload.kind === "attendance.mark") {
    router.push({ pathname: "/attendance/[eventId]", params: { eventId: payload.eventId } });
  } else if (payload.kind === "rsvp.respond") {
    router.push({ pathname: "/events/[id]", params: { id: payload.eventId } });
  } else if (payload.kind === "test.record") {
    router.push({ pathname: "/tests/[teamId]", params: { teamId: payload.teamId } });
  } else if (payload.kind === "message.send") {
    router.push(`/messages/${payload.threadId}`);
  } else {
    router.push("/front-desk");
  }
}

/**
 * The conflict inbox: lists conflicts from the queue, each with Review and Discard.
 */
export default function SyncConflictsScreen() {
  const { t } = useI18n();
  const { conflicts, discard } = useQueue();

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t("mobile.sync.conflicts.title") }} />
      <Screen>
        {conflicts.length === 0 ? (
          <Empty
            illustration="empty-inbox"
            title={t("mobile.sync.conflicts.empty")}
            description=""
          />
        ) : (
          <View className="gap-4">
            {conflicts.map((entry) => (
              <ConflictRow
                key={entry.key}
                entry={entry}
                onReview={() => review(entry)}
                onDiscard={() => {
                  void discard(entry.key);
                }}
              />
            ))}
          </View>
        )}
      </Screen>
    </View>
  );
}
