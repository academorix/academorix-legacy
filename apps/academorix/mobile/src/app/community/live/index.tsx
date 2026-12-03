import { LiveStatePill, useLiveStateLabel } from "@/src/components/community/live-pill";
import { useCommunityOn } from "@/src/components/community/on";
import type { CommunityLive } from "@academorix/api";
import { useCommunityHome, useLiveSessions } from "@academorix/api/react";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { CommunityVideoConsentAsk } from "@/src/components/community/video-consent-ask";
import { Pictogram } from "@/src/components/brand/pictogram";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { MediaStage } from "@/src/components/ui/media-stage";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { StoryRing } from "@/src/components/ui/story-ring";
import { PersonAvatar } from "@/src/components/ui/person-avatar";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { longDate } from "@/src/functions/format.function";
import { memberText } from "@/src/functions/member-text.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf, sportPictogram } from "@/src/functions/programme.function";

/**
 * Live now, scheduled and replays. A "Live now" row of avatars, audience chips, and a two-column
 * grid of cards (the sport pictogram on a team surface: there are no thumbnails); replays below.
 * Starting a session is offered only where the server allows. ACA-3163: a guardian opening it is
 * asked, once per child, about community video (`CommunityVideoConsentAsk`; never an app-wide block).
 */
export default function LiveList() {
  const { t } = useI18n();
  const home = useCommunityHome();
  const live = useLiveSessions(useCommunityOn());
  const [audience, setAudience] = useState<string | null>(null);
  const stateLabel = useLiveStateLabel();
  const canGoLive = (home.data?.livePaths.length ?? 0) > 0;

  const sessions = live.data?.sessions;
  // Held steady so the audiences below only recompute when the sessions change.
  const all = useMemo(() => sessions ?? [], [sessions]);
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
      <Rise index={0}>
        <HeroPoster
          testID="community.live.poster"
          eyebrow={t("mobile.community.title")}
          title={t("mobile.community.live.title")}
          {...(canGoLive
            ? {
                action: {
                  label: t("mobile.community.live.goLive"),
                  testID: "community.live.go",
                  onPress: () => router.push("/community/live/go"),
                },
              }
            : {})}
        />
      </Rise>
      <CommunityVideoConsentAsk />
      <QueryState query={live} title={t("mobile.queryState.title.live")}>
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
                <Rise index={1} className="gap-3">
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
                      <StoryRing
                        key={s.id}
                        testID={`community.live.avatar.${s.id}`}
                        state={s.paused ? "seen" : "live"}
                        stateLabel={`${s.title}. ${stateLabel(s)}. ${s.audience.label}`}
                        {...(s.audience.sportKey
                          ? { programme: programmeOf(s.audience.sportKey) }
                          : {})}
                        caption={memberText(s.audience.label)}
                        liveTag={t("mobile.community.live.state.live")}
                        onPress={() => open(s)}
                      >
                        <PersonAvatar
                          kind="staff"
                          name={s.startedByName}
                          publicId={s.id}
                          className="size-16"
                        />
                      </StoryRing>
                    ))}
                  </ScrollView>
                </Rise>
              ) : null}

              {now.length || upcoming.length ? (
                <Rise index={2}>
                  <Grid sessions={[...now, ...upcoming]} />
                </Rise>
              ) : null}

              {replays.length ? (
                <Rise index={3} className="gap-3">
                  <Text className="font-heading-semibold text-lg text-foreground">
                    {t("mobile.community.live.replays")}
                  </Text>
                  <Grid sessions={replays} />
                </Rise>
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
  const stateLabel = useLiveStateLabel();
  const detail =
    s.state === "ended"
      ? s.replayUntil
        ? t("mobile.community.live.replayUntil", { date: longDate(s.replayUntil) })
        : t("mobile.community.live.state.ended")
      : s.audience.label;
  return (
    <PressableScale
      testID={`community.live.${s.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${s.title}. ${stateLabel(s)}. ${s.audience.label}`}
      onPress={() => open(s)}
      className="overflow-hidden rounded-lg border border-border bg-surface"
    >
      <MediaStage
        ratio="4:5"
        label={s.title}
        {...(s.audience.sportKey ? { programme: programmeOf(s.audience.sportKey) } : {})}
        topStart={<LiveStatePill state={s.state} paused={s.paused} />}
        center={
          <Pictogram
            name={s.audience.sportKey ? sportPictogram(s.audience.sportKey) : "programme-team"}
            size={32}
            rawColor="white"
          />
        }
      />
      <View className="gap-0.5 p-3">
        <Text className="font-heading-semibold text-base text-foreground" numberOfLines={2}>
          {memberText(s.title)}
        </Text>
        <Text className="font-body text-xs text-muted" numberOfLines={2}>
          {memberText(s.state === "ended" ? `${s.audience.label} · ${detail}` : detail)}
        </Text>
      </View>
    </PressableScale>
  );
}
