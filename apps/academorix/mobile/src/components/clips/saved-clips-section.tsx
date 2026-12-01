/*
 * The saved clips section (FA-12a), connected: reads the member's list with `useSavedClips` and removes
 * an entry with `useRemoveSavedClip` (idempotency key and refresh added by the hook), drawing it with the
 * props-driven `SavedClipsList`. The screen that mounts it decides what opening a clip means (a reel or
 * a team clip opens through its own source, which signs the link per press). While no service answers
 * the contract the read rejects with `NotAvailableError` and the section shows nothing: a missing
 * feature is a fact about the server, not a fault to retry.
 */
import { isNotAvailable } from "@academorix/api";
import { useRemoveSavedClip, useSavedClips } from "@academorix/api/react";
import { View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { Eyebrow } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

import type { SavedClip } from "./saved-clip-model";
import { SavedClipsList } from "./saved-clips-list";

export function SavedClipsSection({ onOpen }: { onOpen: (clip: SavedClip) => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const q = useSavedClips();
  const remove = useRemoveSavedClip();

  if (!q.data && q.isError && isNotAvailable(q.error)) return null;

  const onRemove = async (clip: SavedClip) => {
    try {
      await remove.mutateAsync({ id: clip.id });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.clips.saved.removed") });
    } catch (e) {
      toastFailure(toast, t("mobile.clips.saved.removeFailed"), e);
    }
  };

  return (
    <View className="gap-3" testID="clips.saved.section">
      <Eyebrow className="px-1">{t("mobile.clips.saved.title")}</Eyebrow>
      <SavedClipsList
        items={q.data?.items}
        isError={q.isError}
        onOpen={onOpen}
        onRemove={(clip) => void onRemove(clip)}
        onRetry={() => void q.refetch()}
      />
    </View>
  );
}
