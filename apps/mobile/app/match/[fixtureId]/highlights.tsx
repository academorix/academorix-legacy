import { isApiError, type HighlightReelView } from "@academorix/api";
import { useFixtureHighlights, useFlag, usePlayHighlight } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { Alert, Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { formatNumber, longDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/**
 * A match's highlight reels (video.highlights): a guardian sees their own child's reel, an athlete
 * of 18 or over their own — only after the coach approved it, only while the child and everyone
 * left visible still have video consent. Everyone else in the picture is blurred. The server
 * decides all of that (`fixtureHighlights`); "Watch" asks for a fresh five-minute signed link and
 * opens it in the system player. Behind `video.highlights` (and `video.analysis`).
 */
export default function HighlightsScreen() {
  const { t } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: Id<"fixture"> }>();
  const highlights = useFlag("video.highlights") === true;
  const analysis = useFlag("video.analysis") === true;
  const on = highlights && analysis;
  const q = useFixtureHighlights(fixtureId, on);
  if (!on)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("mobile.video.highlights.title") }} />
        <Empty
          pictogram="athlete"
          title={t("mobile.video.highlights.off.title")}
          description={t("mobile.video.highlights.off.body")}
        />
      </Screen>
    );
  return (
    <QueryState query={q}>
      {(reels) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.video.highlights.title") }} />
          {reels.length === 0 ? (
            <Empty
              pictogram="athlete"
              title={t("mobile.video.highlights.empty.title")}
              description={t("mobile.video.highlights.empty.body")}
            />
          ) : (
            reels.map((r) => <ReelCard key={r.id} reel={r} />)
          )}
          <Text className="px-1 font-body text-xs text-muted">
            {t("mobile.video.highlights.privacyNote")}
          </Text>
        </Screen>
      )}
    </QueryState>
  );
}

function ReelCard({ reel: r }: { reel: HighlightReelView }) {
  const { t } = useI18n();
  const play = usePlayHighlight();
  const watch = async () => {
    void Haptics.selectionAsync();
    try {
      const link = await play.mutateAsync(r.id);
      await WebBrowser.openBrowserAsync(link.url);
    } catch (e) {
      Alert.alert(isApiError(e) ? e.message : t("mobile.video.highlights.watchFailed"));
    }
  };
  const label = t("mobile.video.highlights.watch");
  return (
    <Section title={t("mobile.video.highlights.reelOf", { name: r.firstName })} pictogram="athlete">
      <Card className="gap-3">
        <Text className="font-body text-sm text-foreground">
          {t("mobile.video.highlights.summary", {
            date: longDate(r.startsAt),
            clips: r.clipCount,
            seconds: formatNumber(r.durationMs / 1000, { maximumFractionDigits: 0 }),
          })}
        </Text>
        <Text className="font-body text-xs text-muted">
          {t("mobile.video.highlights.blurredNote")}
        </Text>
        <View className="flex-row">
          <Button
            variant="primary"
            isDisabled={play.isPending}
            accessibilityLabel={`${label}: ${r.firstName}`}
            onPress={() => void watch()}
          >
            {play.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">{label}</Button.Label>
          </Button>
        </View>
      </Card>
    </Section>
  );
}
