/*
 * Save / Saved for one clip (FA-12a), shown beside a highlight reel or a team clip. Whether the clip is
 * saved comes from the member's own list (`useSavedClips`, matched by kind + clip id, never recomputed
 * from anything else); a press saves it or removes the saved entry through the mutation hooks, which add
 * the idempotency key and refresh the list. Hidden while no service answers the contract.
 */
import { isNotAvailable, type SavedClipKind } from "@academorix/api";
import {
  savedEntryFor,
  useRemoveSavedClip,
  useSaveClip,
  useSavedClips,
} from "@academorix/api/react";
import { Button } from "heroui-native";
import { Bookmark, BookmarkCheck } from "lucide-react-native";

import { toastFailure } from "@/components/commerce/feedback";
import { Icon } from "@/components/ui/icon";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

export function SaveClipButton({
  kind,
  clipId,
  title,
}: {
  kind: SavedClipKind;
  clipId: string;
  title: string;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const q = useSavedClips();
  const save = useSaveClip();
  const remove = useRemoveSavedClip();

  if (q.isError && isNotAvailable(q.error)) return null;

  const entry = savedEntryFor(q.data?.items, kind, clipId);
  const busy = save.isPending || remove.isPending || q.data === undefined;

  const onPress = async () => {
    try {
      if (entry) {
        await remove.mutateAsync({ id: entry.id });
        toast.show({ variant: "success", label: t("mobile.clips.saved.removed") });
      } else {
        await save.mutateAsync({ kind, clipId });
        toast.show({ variant: "success", label: t("mobile.clips.saved.savedDone") });
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      toastFailure(
        toast,
        t(entry ? "mobile.clips.saved.removeFailed" : "mobile.clips.saved.saveFailed"),
        e,
      );
    }
  };

  return (
    <Button
      size="sm"
      variant="secondary"
      className="min-h-11 self-start"
      isDisabled={busy}
      testID={`clips.save.${kind}.${clipId}`}
      accessibilityLabel={t(
        entry ? "mobile.clips.saved.removeA11y" : "mobile.clips.saved.saveA11y",
        { title },
      )}
      accessibilityState={{ selected: entry !== null, disabled: busy }}
      onPress={() => void onPress()}
    >
      <Icon as={entry ? BookmarkCheck : Bookmark} size={18} color={entry ? "accent" : "muted"} />
      <Button.Label className="font-body-semibold">
        {t(entry ? "mobile.clips.saved.savedState" : "mobile.clips.saved.save")}
      </Button.Label>
    </Button>
  );
}
