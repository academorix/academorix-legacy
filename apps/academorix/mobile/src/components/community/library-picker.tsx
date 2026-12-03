import type { MediaItemView } from "@academorix/api";
import { useCopyLibraryMedia, useMediaLibrary } from "@academorix/api/react";
import type { FileDraft } from "@academorix/domain";
import { Button, Spinner } from "heroui-native";
import { Check, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { PressableScale } from "@/src/components/ui/press";
import { QueryState } from "@/src/components/ui/screen";
import { Image } from "@/src/components/ui/styled";
import { shortDate } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useToast } from "@/src/functions/toast.function";

/*
 * The composer's "Academy library" (ACA-3280, MobileCommsStories frame 9 "Pick a picture"): photos
 * the academy already holds, "Photo yes only". The server's media library (ACA-893, `GET /files/media`)
 * lists a community photo only while every child tagged in it still has a family yes to photos, and
 * checks that consent again when a photo is copied (`useCopyLibraryMedia`) into a new community photo
 * of the author's; the post then goes through the composer's own tagging and the server's consent gate
 * like any photo. Offered only to members who manage the library (`media.manage`), as the server
 * allows; anyone else picks from the phone ("Recent").
 */
export function LibraryPicker({
  chosenIds,
  disabled,
  onPick,
}: {
  /** Library items already copied into this post (shown ticked). */
  chosenIds: ReadonlySet<string>;
  disabled: boolean;
  /** The copy, clean and ready to post, with the library's thumbnail as its preview. */
  onPick: (photo: FileDraft, libraryId: string) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const lib = useMediaLibrary("community_media", true);
  const copy = useCopyLibraryMedia();
  const [busyId, setBusyId] = useState<string | null>(null);

  const choose = (item: MediaItemView) => {
    setBusyId(item.id);
    copy.mutate(
      { fileId: item.id, purpose: "community_media" },
      {
        onSuccess: (file) => {
          void Haptics.selectionAsync();
          // An uploaded file (a FileRef): the route attaches its id and uploads nothing; the
          // library's thumbnail is only the composer's preview.
          const copied: FileDraft & Pick<typeof file, "id" | "status"> = {
            id: file.id,
            status: file.status,
            name: file.name,
            mime: file.mime,
            sizeBytes: file.sizeBytes,
            url: item.thumbnailUrl,
          };
          onPick(copied, item.id);
        },
        onError: (e) => toastFailure(toast, t("mobile.feedback.wentWrong"), e),
        onSettled: () => setBusyId(null),
      },
    );
  };

  return (
    <View className="gap-3" testID="community.compose.library">
      <Notice
        tone="success"
        icon={ShieldCheck}
        compact
        role="none"
        title={t("mobile.community.compose.library.photoYesTitle")}
        testID="community.compose.library.photoYes"
      >
        {t("mobile.community.compose.library.photoYesNote")}
      </Notice>
      <QueryState query={lib} title={t("mobile.queryState.title.community")}>
        {(data) => {
          const items = data.pages.flatMap((p) => p.items);
          if (items.length === 0)
            return (
              <Text className="px-1 font-body text-sm text-muted" accessibilityRole="text">
                {t("files.library.empty")}
              </Text>
            );
          return (
            <View className="gap-3">
              <View className="flex-row flex-wrap gap-1">
                {items.map((item) => {
                  const words = t("mobile.community.compose.library.item", {
                    date: shortDate(item.uploadedAt),
                  });
                  const chosen = chosenIds.has(item.id);
                  const busy = busyId === item.id;
                  return (
                    <PressableScale
                      key={item.id}
                      testID={`community.compose.library.${item.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={t("files.library.useNamed", { item: words })}
                      accessibilityState={{ selected: chosen, busy, disabled: disabled || chosen }}
                      disabled={disabled || chosen || busyId !== null}
                      onPress={() => choose(item)}
                      className="aspect-square w-[32.5%] overflow-hidden rounded-md bg-surface-secondary"
                    >
                      <Image
                        source={{ uri: item.thumbnailUrl }}
                        contentFit="cover"
                        className="size-full"
                        accessible={false}
                      />
                      {chosen ? (
                        <View className="absolute end-1.5 top-1.5 size-6 items-center justify-center rounded-full bg-accent">
                          <Icon as={Check} size={14} color="accent-foreground" />
                        </View>
                      ) : null}
                      {busy ? (
                        <View
                          className="absolute inset-0 items-center justify-center bg-black/50"
                          accessibilityLabel={t("files.library.adding")}
                        >
                          <Spinner size="sm" />
                        </View>
                      ) : null}
                    </PressableScale>
                  );
                })}
              </View>
              {lib.hasNextPage ? (
                <Button
                  variant="secondary"
                  testID="community.compose.library.more"
                  isDisabled={lib.isFetchingNextPage}
                  onPress={() => void lib.fetchNextPage()}
                >
                  <Button.Label className="font-body-semibold">
                    {t("mobile.community.compose.library.more")}
                  </Button.Label>
                </Button>
              ) : null}
            </View>
          );
        }}
      </QueryState>
    </View>
  );
}
