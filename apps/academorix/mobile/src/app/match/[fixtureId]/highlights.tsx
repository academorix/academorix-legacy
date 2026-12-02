import { isApiError, type HighlightReelView } from "@academorix/api";
import { useFixtureHighlights, useFlag, usePlayHighlight } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Stack, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Play } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { useChalk } from "@/src/components/story/dark";
import { ProcessedInNotice } from "@/src/components/video/processed-in-notice";
import { SampleResultNotice } from "@/src/components/video/sample-result-notice";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { GlassTag } from "@/src/components/ui/media-stage";
import { PhotoCard } from "@/src/components/ui/photo-card";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatNumber, longDate } from "@/src/functions/format.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * A match's highlight reels (video.highlights): a guardian sees their own child's reel, an athlete
 * of 18 or over their own — only after the coach approved it, only while the child and everyone
 * left visible still have video consent. Everyone else in the picture is blurred. The server
 * decides all of that (`fixtureHighlights`); "Watch" asks for a fresh five-minute signed link and
 * opens it in the system player. Behind `video.highlights` (and `video.analysis`).
 */
export default function HighlightsScreen() {
  const { t } = useI18n();
  const tn = useTn();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: Id<"fixture"> }>();
  const highlights = useFlag("video.highlights") === true;
  const analysis = useFlag("video.analysis") === true;
  const on = highlights && analysis;
  const q = useFixtureHighlights(fixtureId, on);
  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.video.highlights.title")}
        illustration="onboarding"
        testID="video.highlights.fixture.off"
        title={t("mobile.video.highlights.off.title")}
        description={t("mobile.video.highlights.off.body")}
      />
    );
  return (
    <QueryState query={q} title={t("mobile.queryState.title.highlights")}>
      {(reels) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.video.highlights.title") }} />
          <HeroPoster
            index={0}
            testID="video.highlights.fixture.poster"
            programme={reels[0]?.sportKey}
            eyebrow={reels[0] ? longDate(reels[0].startsAt) : t("mobile.video.highlights.title")}
            title={t("mobile.video.highlights.title")}
          />
          {reels.length === 0 ? (
            <Empty
              illustration="onboarding"
              title={t("mobile.video.highlights.empty.title")}
              description={t("mobile.video.highlights.empty.body")}
            />
          ) : (
            reels.map((r, i) => (
              <Rise key={r.id} index={i + 1}>
                <ReelCard reel={r} />
              </Rise>
            ))
          )}
          <Rise index={reels.length + 1}>
            <Text className="px-1 font-body text-xs text-muted">
              {tn("mobile.video.highlights.privacyNote")}
            </Text>
          </Rise>
        </Screen>
      )}
    </QueryState>
  );
}

function ReelCard({ reel: r }: { reel: HighlightReelView }) {
  const { t } = useI18n();
  const play = usePlayHighlight();
  const chalk = useChalk();
  const online = useIsOnline();
  const watch = async () => {
    // Watching asks for a fresh signed link: it needs a connection (the line below says so).
    if (play.isPending || !online) return;
    void Haptics.selectionAsync();
    try {
      const link = await play.mutateAsync(r.id);
      await WebBrowser.openBrowserAsync(link.url);
    } catch (e) {
      Alert.alert(isApiError(e) ? e.message : t("mobile.video.highlights.watchFailed"));
    }
  };
  const label = t("mobile.video.highlights.watch");
  const seconds = formatNumber(r.durationMs / 1000, { maximumFractionDigits: 0 });
  return (
    <View className="gap-2">
      {/* Each reel carries the server's marker, and where it was processed. */}
      <SampleResultNotice sample={r.sample} />
      <ProcessedInNotice processedIn={r.processedIn} />
      <PhotoCard
        testID={`video.highlights.watch.${r.id}`}
        programme={programmeOf(r.sportKey)}
        pictureLabel={t("mobile.video.highlights.pictureLabel")}
        title={t("mobile.video.highlights.reelOf", { name: r.firstName })}
        subtitle={t("mobile.video.highlights.summary", {
          date: longDate(r.startsAt),
          clips: r.clipCount,
          seconds,
        })}
        scrim
        topStart={
          <GlassTag
            label={label}
            leading={<Icon as={Play} size={14} rawColor={chalk} fill={chalk} />}
          />
        }
        bottomEnd={<GlassTag label={t("mobile.video.highlights.duration", { seconds })} />}
        accessibilityLabel={`${label}: ${r.firstName}`}
        onPress={() => void watch()}
      />
      <Text className="px-1 font-body text-xs text-muted">
        {t("mobile.video.highlights.blurredNote")}
      </Text>
      {!online ? (
        <Text
          testID={`video.highlights.watch.offline.${r.id}`}
          accessibilityLiveRegion="polite"
          className="px-1 font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </View>
  );
}
