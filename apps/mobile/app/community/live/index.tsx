import type { CommunityLive } from "@academorix/api";
import { useCommunityHome, useLiveSessions } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Radio, Video } from "lucide-react-native";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

const ORDER = { live: 0, scheduled: 1, ended: 2 } as const;

/** Live now, scheduled and replays. Starting a session is offered only where the server allows. */
export default function LiveList() {
  const { t } = useI18n();
  const home = useCommunityHome();
  const live = useLiveSessions();
  const canGoLive = (home.data?.livePaths.length ?? 0) > 0;
  const sessions = useMemo(
    () =>
      live.data
        ? [...live.data.sessions].sort((a, b) => ORDER[a.state] - ORDER[b.state])
        : undefined,
    [live.data],
  );
  return (
    <ListScreen
      testID="community.live.list"
      data={sessions}
      keyExtractor={(s) => s.id}
      onRefresh={() => live.refetch()}
      pending={<QueryState query={live}>{() => null}</QueryState>}
      header={
        canGoLive ? (
          <Button
            size="lg"
            testID="community.live.go"
            accessibilityLabel={t("mobile.community.live.goLive")}
            onPress={() => router.push("/community/live/go")}
          >
            <Icon as={Radio} size={18} color="accent-foreground" />
            <Button.Label className="font-body-semibold">
              {t("mobile.community.live.goLive")}
            </Button.Label>
          </Button>
        ) : undefined
      }
      empty={
        <Empty
          illustration="team-pennant"
          title={t("mobile.community.live.emptyTitle")}
          description={
            live.data && !live.data.video
              ? t("mobile.community.live.videoOff")
              : t("mobile.community.live.emptyBody")
          }
        />
      }
      renderItem={(s) => <Row s={s} />}
    />
  );
}

function Row({ s }: { s: CommunityLive }) {
  const { t } = useI18n();
  const when = s.startedAt ? relativeFromNow(s.startedAt) : null;
  return (
    <Pressable
      testID={`community.live.${s.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${s.title}. ${t(`mobile.community.live.state.${s.state}`)}. ${s.audience.label}`}
      onPress={() => router.push({ pathname: "/community/live/[id]", params: { id: s.id } })}
      className="gap-2 rounded-md border border-border bg-surface p-4"
    >
      <View className="flex-row items-center gap-2">
        <Pill
          label={t(`mobile.community.live.state.${s.state}`)}
          tone={s.state === "live" ? "danger" : "neutral"}
          icon={s.state === "live" ? Radio : Video}
        />
        <Text className="flex-1 font-body text-xs text-muted" numberOfLines={1}>
          {s.audience.label}
          {when ? ` · ${when}` : ""}
        </Text>
      </View>
      <Text className="font-heading-semibold text-lg text-foreground">{s.title}</Text>
      <Text className="font-body text-sm text-muted">
        {t("mobile.community.live.startedBy", { name: s.startedByName })}
      </Text>
    </Pressable>
  );
}
