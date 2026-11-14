import { isApiError, type HighlightReelView } from "@academorix/api";
import {
  useApproveHighlight,
  useFlag,
  useHighlightQueue,
  useHighlightReview,
  usePlayHighlight,
  useRejectHighlight,
} from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { Stack } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { AiMark } from "@/components/ui/ai-mark";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { formatNumber, longDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/**
 * The coach's highlight reel approvals on the phone (video.highlights). Each reel shows one
 * player; everyone who isn't a confirmed, video-consented player is blurred. Preview opens a
 * five-minute signed link; "Share with the family" uses the single-use token of this review (the
 * server refuses a used or stale one). The server decides who may approve; this screen only hides.
 */
export default function HighlightQueueScreen() {
  const { t } = useI18n();
  const highlights = useFlag("video.highlights") === true;
  const analysis = useFlag("video.analysis") === true;
  const on = highlights && analysis;
  const q = useHighlightQueue(on);
  if (!on)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("mobile.video.highlights.queueTitle") }} />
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
          <Stack.Screen options={{ title: t("mobile.video.highlights.queueTitle") }} />
          {reels.length === 0 ? (
            <Empty
              pictogram="athlete"
              title={t("mobile.video.highlights.queueEmpty.title")}
              description={t("mobile.video.highlights.queueEmpty.body")}
            />
          ) : (
            reels.map((r) => <QueueItem key={r.id} reel={r} />)
          )}
        </Screen>
      )}
    </QueryState>
  );
}

function QueueItem({ reel: r }: { reel: HighlightReelView }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const reviewLabel = t("mobile.video.highlights.review");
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
        <View className="flex-row flex-wrap gap-2">
          <Pill
            label={t("mobile.video.highlights.blurred", { count: r.blurredTracks })}
            tone="neutral"
            icon={null}
          />
          <Pill
            label={t("mobile.video.highlights.othersVisible", { count: r.othersVisible })}
            tone="neutral"
            icon={null}
          />
        </View>
        {open ? (
          <Decision reelId={r.id} name={r.firstName} onDone={() => setOpen(false)} />
        ) : (
          <View className="flex-row">
            <Button
              variant="secondary"
              accessibilityLabel={`${reviewLabel}: ${r.firstName}`}
              onPress={() => setOpen(true)}
            >
              <Button.Label className="font-body-semibold">{reviewLabel}</Button.Label>
            </Button>
          </View>
        )}
      </Card>
    </Section>
  );
}

function Decision({
  reelId,
  name,
  onDone,
}: {
  reelId: HighlightReelView["id"];
  name: string;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const review = useHighlightReview(reelId);
  const play = usePlayHighlight();
  const approve = useApproveHighlight();
  const reject = useRejectHighlight();
  const token = review.data?.approvalToken ?? null;
  const fail = (e: unknown, fallback: string) => Alert.alert(isApiError(e) ? e.message : fallback);
  const preview = async () => {
    try {
      await WebBrowser.openBrowserAsync((await play.mutateAsync(reelId)).url);
    } catch (e) {
      fail(e, t("mobile.video.highlights.watchFailed"));
    }
  };
  const share = async () => {
    if (!token) return;
    try {
      await approve.mutateAsync({ id: reelId, approvalToken: token });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onDone();
    } catch (e) {
      fail(e, t("mobile.video.highlights.shareFailed"));
      void review.refetch();
    }
  };
  const keepBack = async () => {
    try {
      await reject.mutateAsync({ id: reelId });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      onDone();
    } catch (e) {
      fail(e, t("mobile.video.highlights.rejectFailed"));
    }
  };
  const previewLabel = t("mobile.video.highlights.preview");
  const shareLabel = t("mobile.video.highlights.share");
  const rejectLabel = t("mobile.video.highlights.reject");
  return (
    <View className="gap-3">
      <Text className="font-body text-xs text-muted">{t("mobile.video.highlights.checkNote")}</Text>
      <View className="flex-row flex-wrap gap-2">
        <Button
          variant="secondary"
          isDisabled={play.isPending}
          accessibilityLabel={`${previewLabel}: ${name}`}
          onPress={() => void preview()}
        >
          {play.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{previewLabel}</Button.Label>
        </Button>
        <Button
          variant="primary"
          isDisabled={!token || approve.isPending}
          accessibilityLabel={`${shareLabel}: ${name}`}
          onPress={() => void share()}
        >
          {approve.isPending ? <ButtonSpinner /> : <AiMark size={16} />}
          <Button.Label className="font-body-semibold">{shareLabel}</Button.Label>
        </Button>
        <Button
          variant="ghost"
          isDisabled={reject.isPending}
          accessibilityLabel={`${rejectLabel}: ${name}`}
          onPress={() => void keepBack()}
        >
          <Button.Label className="font-body-semibold">{rejectLabel}</Button.Label>
        </Button>
      </View>
    </View>
  );
}
