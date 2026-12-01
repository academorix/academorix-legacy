/*
 * The saved clips list (FA-12a): props-driven, no hooks and no data, so the screen that mounts it brings
 * the data (the contract is `packages/academorix/api/src/core/coaching/saved-clips.ts`, no service yet). One row per
 * clip: the title with its kind, date and length, opening the clip while it is available; a clip that is
 * gone says so and cannot be opened; each row has its own Remove. Loading is a skeleton, an empty list
 * says what to do, a failed read names what did not load and offers a retry.
 */
import { Button, Skeleton } from "heroui-native";
import { Film } from "lucide-react-native";
import { View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

import {
  canOpenClip,
  lengthLabel,
  newestFirst,
  savedClipsView,
  type SavedClip,
} from "./saved-clip-model";

export function SavedClipsList({
  items,
  isError,
  onOpen,
  onRemove,
  onRetry,
}: {
  items: readonly SavedClip[] | undefined;
  isError: boolean;
  onOpen: (clip: SavedClip) => void;
  onRemove: (clip: SavedClip) => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const view = savedClipsView({ items, isError });

  if (view === "loading")
    return (
      <View className="gap-3" testID="clips.saved.loading">
        <Skeleton className="h-16 rounded-lg" />
        <Skeleton className="h-16 rounded-lg" />
        <Skeleton className="h-16 rounded-lg" />
      </View>
    );

  if (view === "error")
    return (
      <Empty
        calm
        compact
        pictogram="report"
        testID="clips.saved.error"
        title={t("mobile.clips.saved.loadFailed")}
        actionLabel={t("mobile.queryState.retry")}
        actionTestID="clips.saved.retry"
        onAction={onRetry}
      />
    );

  if (view === "empty")
    return (
      <Empty
        calm
        compact
        pictogram="report"
        testID="clips.saved.empty"
        title={t("mobile.clips.saved.emptyTitle")}
        description={t("mobile.clips.saved.emptyBody")}
      />
    );

  return (
    <View className="gap-4" testID="clips.saved.list">
      {newestFirst(items ?? []).map((clip) => {
        const kind = t(
          clip.kind === "reel"
            ? "mobile.clips.saved.kind.reel"
            : "mobile.clips.saved.kind.community",
        );
        const date = shortDate(clip.savedAt.slice(0, 10));
        const length = lengthLabel(clip.durationSec);
        const open = canOpenClip(clip);
        return (
          <View key={clip.id} className="gap-2">
            <StripeRow
              testID={`clips.saved.row.${clip.id}`}
              title={clip.title}
              subtitle={`${kind} · ${date}${length ? ` · ${length}` : ""}`}
              accessibilityLabel={t("mobile.clips.saved.rowA11y", {
                title: clip.title,
                kind,
                date,
                duration: length ? t("mobile.clips.saved.duration", { time: length }) : "",
              })}
              {...(open ? { onPress: () => onOpen(clip) } : {})}
              leading={<Icon as={Film} size={20} color="muted" />}
              trailing={
                open ? undefined : (
                  <Pill rowHeight label={t("mobile.clips.saved.gone")} tone="neutral" />
                )
              }
            />
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11 self-start"
              testID={`clips.saved.remove.${clip.id}`}
              accessibilityLabel={t("mobile.clips.saved.removeA11y", { title: clip.title })}
              onPress={() => onRemove(clip)}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.clips.saved.remove")}
              </Button.Label>
            </Button>
          </View>
        );
      })}
    </View>
  );
}
