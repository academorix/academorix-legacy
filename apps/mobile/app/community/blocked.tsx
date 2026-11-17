import { useCommunityBlocks, useSetBlock } from "@academorix/api/react";
import { UserX } from "lucide-react-native";
import { Text, View } from "react-native";
import { Button } from "heroui-native";

import { errorText } from "@/components/safety/labels";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { useIsOnline } from "@/lib/connectivity";
import { relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/** Members I blocked. The server returns ids only, so rows say "Blocked member" with an Unblock. */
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
              {t("mobile.community.blocked.member")}
            </Text>
            <Text className="font-body text-xs text-muted">{relativeFromNow(b.at)}</Text>
          </View>
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            isDisabled={set.isPending || !online}
            testID={`community.blocked.${b.userId}.unblock`}
            accessibilityLabel={t("mobile.community.blocked.unblock")}
            onPress={() =>
              set
                .mutateAsync({ userId: b.userId, on: false })
                .then(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
                .catch((e: unknown) => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({ variant: "danger", label: errorText(t, e) });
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
