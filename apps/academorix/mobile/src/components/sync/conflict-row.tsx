import type { QueueEntry } from "@/src/functions/mutation-queue.function";
import { relativeFromNow } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useNow } from "@/src/components/coach/use-now";
import { Button } from "heroui-native";
import { Text, View } from "react-native";
import * as Haptics from "@/src/functions/haptics.function";

function kindLabel(
  t: ReturnType<typeof useI18n>["t"],
  kind: QueueEntry["payload"]["kind"],
): string {
  if (kind === "attendance.mark") return t("mobile.sync.kind.attendance");
  if (kind === "desk.checkIn") return t("mobile.sync.kind.deskCheckIn");
  if (kind === "test.record") return t("mobile.sync.kind.testRecord");
  if (kind === "message.send") return t("mobile.sync.kind.message");
  return t("mobile.sync.kind.rsvp");
}

/**
 * A conflict row: kind label, server message, relative time, Review and Discard buttons.
 * Test IDs: sync-conflict-review, sync-conflict-discard.
 */
export function ConflictRow({
  entry,
  onReview,
  onDiscard,
}: {
  entry: QueueEntry;
  onReview: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const now = useNow();
  const kind = kindLabel(t, entry.payload.kind);
  const when = relativeFromNow(new Date(entry.createdAt).toISOString(), now);

  return (
    <View className="gap-3 rounded-md border border-border bg-surface p-4">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-1">
          <Text className="font-body-bold text-base text-foreground">{kind}</Text>
          <Text className="font-body text-sm text-muted">{when}</Text>
        </View>
        <View className="flex-row gap-2">
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              void Haptics.selectionAsync();
              onReview();
            }}
            testID="sync-conflict-review"
            accessibilityLabel={t("mobile.sync.conflicts.review")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.sync.conflicts.review")}
            </Button.Label>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              void Haptics.selectionAsync();
              onDiscard();
            }}
            testID="sync-conflict-discard"
            accessibilityLabel={t("mobile.sync.conflicts.discard")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.sync.conflicts.discard")}
            </Button.Label>
          </Button>
        </View>
      </View>
      {entry.conflict?.message ? (
        <Text className="font-body text-sm text-foreground">{entry.conflict.message}</Text>
      ) : null}
    </View>
  );
}
