import { useCommunityOn } from "@/components/community/on";
import type { CommunityLive } from "@academorix/api";
import { useCommunityHome, useLiveSessions } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Radio } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { FilterChip } from "@/components/coach/filter-chip";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { RoleAvatar } from "@/components/ui/role-avatar";
import { QueryState, Screen } from "@/components/ui/screen";
import { longDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { sportPictogram } from "@/lib/programme";

/** A small red "LIVE" pill: the word and the radio glyph, never colour alone. */
function LivePill({ label }: { label: string }) {
  return (
    <View className="flex-row items-center gap-1 self-start rounded-full bg-danger px-2 py-0.5">
      <Icon as={Radio} size={11} rawColor="white" />
      <Text className="font-body-bold text-[11px] uppercase text-white">{label}</Text>
    </View>
  );
}

/**
 * Live now, scheduled and replays. A "Live now" row of avatars, audience chips, and a two-column
 * grid of cards (the sport pictogram on a team surface: there are no thumbnails); replays below.
 * Starting a session is offered only where the server allows.
 */
export default function LiveList() {
  const { t } = useI18n();
  const home = useCommunityHome();
  const live = useLiveSessions(useCommunityOn());
  const [audience, setAudience] = useState<string | null>(null);
  const canGoLive = (home.data?.livePaths.length ?? 0) > 0;

  const all = live.data?.sessions ?? [];
  const audiences = useMemo(
    () => [...new Map(all.map((s) => [s.audience.scopePath, s.audience.label])).entries()],
    [all],
  );
  const shown = all.filter((s) => !audience || s.audience.scopePath === audience);
  const now = shown.filter((s) => s.state === "live");
  const upcoming = shown.filter((s) => s.state === "scheduled");
  const replays = shown.filter((s) => s.state === "ended");

  return (
    <Screen testID="community.live.list" onRefresh={() => live.refetch()}>
      {canGoLive ? (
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
      ) : null}
      <QueryState query={live}>
        {() =>
          all.length === 0 ? (
            <Empty
              illustration="team-pennant"
              title={t("mobile.community.live.emptyTitle")}
              description={
                live.data && !live.data.video
                  ? t("mobile.community.live.videoOff")
                  : t("mobile.community.live.emptyBody")
              }
            />
          ) : (
            <View className="gap-6">
              {audiences.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerClassName="gap-2"
                >
                  <FilterChip
                    label={t("mobile.community.filter.all")}
                    selected={audience === null}
                    onPress={() => setAudience(null)}
                  />
                  {audiences.map(([path, label]) => (
                    <FilterChip
                      key={path}
                      label={label}
                      selected={audience === path}
                      onPress={() => setAudience(path)}
                    />
                  ))}
                </ScrollView>
              ) : null}

              {now.length ? (
                <View className="gap-3">
                  <Text className="font-heading-semibold text-lg text-foreground">
                    {t("mobile.community.live.now")}
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerClassName="gap-4"
                    testID="community.live.now"
                  >
                    {now.map((s) => (
                      <Pressable
                        key={s.id}
                        testID={`community.live.avatar.${s.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${s.title}. ${t("mobile.community.live.state.live")}. ${s.audience.label}`}
                        onPress={() => open(s)}
                        className="w-20 items-center gap-1"
                      >
                        <View className="rounded-full border-[3px] border-danger p-0.5">
                          <RoleAvatar
                            name={s.startedByName}
                            role="coach"
                            seed={s.id}
                            shape="circle"
                            className="size-16"
                          />
                        </View>
                        <View className="-mt-3">
                          <LivePill label={t("mobile.community.live.state.live")} />
                        </View>
                        <Text className="font-body text-xs text-foreground" numberOfLines={1}>
                          {s.audience.label}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {now.length || upcoming.length ? <Grid sessions={[...now, ...upcoming]} /> : null}

              {replays.length ? (
                <View className="gap-3">
                  <Text className="font-heading-semibold text-lg text-foreground">
                    {t("mobile.community.live.replays")}
                  </Text>
                  <Grid sessions={replays} />
                </View>
              ) : null}
            </View>
          )
        }
      </QueryState>
    </Screen>
  );
}

const open = (s: CommunityLive) =>
  router.push({ pathname: "/community/live/[id]", params: { id: s.id } });

function Grid({ sessions }: { sessions: readonly CommunityLive[] }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {sessions.map((s) => (
        <View key={s.id} className="w-[48%]">
          <LiveCard s={s} />
        </View>
      ))}
    </View>
  );
}

function LiveCard({ s }: { s: CommunityLive }) {
  const { t } = useI18n();
  const detail =
    s.state === "ended"
      ? s.replayUntil
        ? t("mobile.community.live.replayUntil", { date: longDate(s.replayUntil) })
        : t("mobile.community.live.state.ended")
      : s.audience.label;
  return (
    <Pressable
      testID={`community.live.${s.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${s.title}. ${t(`mobile.community.live.state.${s.state}`)}. ${s.audience.label}`}
      onPress={() => open(s)}
      className="overflow-hidden rounded-md border border-border bg-surface"
    >
      <View className="aspect-[4/5] items-center justify-center bg-programme-team">
        <Pictogram
          name={s.audience.sportKey ? sportPictogram(s.audience.sportKey) : "programme-team"}
          size={32}
          rawColor="white"
        />
        <View className="absolute start-2 top-2">
          {s.state === "live" ? (
            <LivePill label={t("mobile.community.live.state.live")} />
          ) : (
            <View className="rounded-full bg-black/55 px-2 py-0.5">
              <Text className="font-body-bold text-[11px] uppercase text-white">
                {t(`mobile.community.live.state.${s.state}`)}
              </Text>
            </View>
          )}
        </View>
      </View>
      <View className="gap-0.5 p-3">
        <Text className="font-heading-semibold text-base text-foreground" numberOfLines={2}>
          {s.title}
        </Text>
        <Text className="font-body text-xs text-muted" numberOfLines={2}>
          {s.state === "ended" ? `${s.audience.label} · ${detail}` : detail}
        </Text>
      </View>
    </Pressable>
  );
}
