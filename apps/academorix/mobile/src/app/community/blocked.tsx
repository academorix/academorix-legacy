import { useCommunityBlocks, useSetBlock } from "@academorix/api/react";
import { UserX } from "lucide-react-native";
import { Text, View } from "react-native";
import { Button } from "heroui-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { relativeFromNow } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * Members I blocked, each named as they were last shown in this academy (the server's answer, my
 * own list only); a member who never posted or commented here reads "Blocked member".
 */
export default function BlockedMembers() {
  const { t } = useI18n();
  const { toast } = useToast();
  const blocks = useCommunityBlocks();
  const set = useSetBlock();
  const online = useIsOnline();
  return (
    <ListScreen
      testID="community.blocked"
      data={blocks.data}
      grouped
      keyExtractor={(b) => b.userId}
      onRefresh={() => blocks.refetch()}
      pending={
        <QueryState query={blocks} title={t("mobile.queryState.title.blocked")}>
          {() => null}
        </QueryState>
      }
      empty={
        <Empty
          illustration="team-pennant"
          title={t("mobile.community.blocked.emptyTitle")}
          description={t("mobile.community.blocked.emptyBody")}
        />
      }
      header={
        <View className="gap-2">
          <Text className="px-1 font-body text-sm text-muted">
            {t("mobile.community.blocked.intro")}
          </Text>
          {!online ? (
            <Text testID="community.blocked.offline" className="px-1 font-body text-sm text-muted">
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
        </View>
      }
      renderItem={(b) => (
        <View
          className="min-h-14 flex-row items-center gap-3 px-4 py-3"
          testID={`community.blocked.${b.userId}`}
        >
          <View className="size-10 items-center justify-center rounded-full bg-surface-secondary">
            <Icon as={UserX} size={20} color="muted" />
          </View>
          <View className="flex-1">
            <Text className="font-body-semibold text-base text-foreground">
              {b.name ? memberText(b.name) : t("mobile.community.blocked.member")}
            </Text>
            <Text className="font-body text-xs text-muted">{relativeFromNow(b.at)}</Text>
          </View>
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            isDisabled={set.isPending || !online}
            testID={`community.blocked.${b.userId}.unblock`}
            accessibilityLabel={
              b.name
                ? t("mobile.community.blocked.unblockName", { name: b.name })
                : t("mobile.community.blocked.unblock")
            }
            onPress={() =>
              set
                .mutateAsync({ userId: b.userId, on: false })
                .then(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
                .catch((e: unknown) => {
                  toastFailure(toast, t("mobile.feedback.wentWrong"), e);
                })
            }
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.community.blocked.unblock")}
            </Button.Label>
          </Button>
        </View>
      )}
    />
  );
}
