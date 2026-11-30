import { isApiError, type HighlightReelView } from "@academorix/api";
import {
  useApproveHighlight,
  useFlag,
  useHighlightQueue,
  useHighlightReview,
  usePlayHighlight,
  useRejectHighlight,
} from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { Stack } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { ReadNotice } from "@/src/components/development/read-notice";
import { reviewShare } from "@/src/components/development/state-model";
import { AiMark } from "@/src/components/ui/ai-mark";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Rise } from "@/src/components/ui/rise";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ProcessedInNotice } from "@/src/components/video/processed-in-notice";
import { SampleResultNotice } from "@/src/components/video/sample-result-notice";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatNumber, longDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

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
      <MessageScreen
        headerTitle={t("mobile.video.highlights.queueTitle")}
        illustration="onboarding"
        title={t("mobile.video.highlights.off.title")}
        description={t("mobile.video.highlights.off.body")}
      />
    );
  return (
    <QueryState query={q} title={t("mobile.queryState.title.highlights")}>
      {(reels) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.video.highlights.queueTitle") }} />
          <HeroPoster
            index={0}
            testID="video.highlights.poster"
            eyebrow={t("mobile.video.highlights.title")}
            title={t("mobile.video.highlights.queueTitle")}
          />
          {reels.length === 0 ? (
            <Empty
              illustration="onboarding"
              title={t("mobile.video.highlights.queueEmpty.title")}
              description={t("mobile.video.highlights.queueEmpty.body")}
            />
          ) : (
            reels.map((r, i) => (
              <Rise key={r.id} index={i + 1}>
                <QueueItem reel={r} />
              </Rise>
            ))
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
  const name = r.firstName;
  return (
    <StripeRow
      testID={`video.highlights.reel.${r.id}`}
      title={memberText(t("mobile.video.highlights.reelOf", { name }))}
      subtitle={t("mobile.video.highlights.summary", {
        date: longDate(r.startsAt),
        clips: r.clipCount,
        seconds: formatNumber(r.durationMs / 1000, { maximumFractionDigits: 0 }),
      })}
      subtitleLines={2}
      programme={programmeOf(r.sportKey)}
      leading={
        <Face
          kind="athlete"
          size="base"
          firstName={name}
          lastName=""
          seed={r.athleteId}
          sportKey={r.sportKey}
        />
      }
    >
      {/* Each reel carries the server's marker, and where it was processed. */}
      <SampleResultNotice sample={r.sample} />
      <ProcessedInNotice processedIn={r.processedIn} />
      <View className="flex-row flex-wrap gap-2">
        <Pill
          label={t("mobile.video.highlights.blurred", { count: r.blurredTracks })}
          tone="neutral"
          icon={null}
          rowHeight
        />
        <Pill
          label={t("mobile.video.highlights.othersVisible", { count: r.othersVisible })}
          tone="neutral"
          icon={null}
          rowHeight
        />
        {r.retentionUntil ? (
          <Pill
            label={t("mobile.video.highlights.keptUntil", { date: longDate(r.retentionUntil) })}
            tone="neutral"
            icon={null}
            rowHeight
          />
        ) : null}
      </View>
      {open ? (
        <Decision reelId={r.id} name={name} onDone={() => setOpen(false)} />
      ) : (
        <View className="flex-row">
          <Button
            variant="secondary"
            testID={`video.highlights.review.${r.id}`}
            accessibilityLabel={`${reviewLabel}: ${name}`}
            onPress={() => setOpen(true)}
            className="min-h-11"
          >
            <Button.Label className="font-body-semibold">{reviewLabel}</Button.Label>
          </Button>
        </View>
      )}
    </StripeRow>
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
  const online = useIsOnline();
  const token = review.data?.approvalToken ?? null;
  const shareState = reviewShare({
    token,
    hasData: review.data !== undefined,
    isError: review.isError,
  });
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
          isDisabled={play.isPending || !online}
          testID={`video.highlights.preview.${reelId}`}
          accessibilityLabel={`${previewLabel}: ${name}`}
          onPress={() => void preview()}
          className="min-h-11"
        >
          {play.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{previewLabel}</Button.Label>
        </Button>
        <Button
          variant="primary"
          isDisabled={!token || approve.isPending || !online}
          testID={`video.highlights.share.${reelId}`}
          accessibilityLabel={`${shareLabel}: ${name}`}
          onPress={() => void share()}
          className="min-h-11"
        >
          {approve.isPending || shareState === "checking" ? (
            <ButtonSpinner />
          ) : (
            <AiMark size={16} />
          )}
          <Button.Label className="font-body-semibold">{shareLabel}</Button.Label>
        </Button>
        <Button
          variant="ghost"
          isDisabled={reject.isPending || !online}
          testID={`video.highlights.reject.${reelId}`}
          accessibilityLabel={`${rejectLabel}: ${name}`}
          onPress={() => void keepBack()}
          className="min-h-11"
        >
          {reject.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{rejectLabel}</Button.Label>
        </Button>
      </View>
      {shareState === "checking" ? (
        <Text
          testID={`video.highlights.checking.${reelId}`}
          accessibilityLiveRegion="polite"
          className="font-body text-xs text-muted"
        >
          {t("mobile.development.state.reviewChecking")}
        </Text>
      ) : null}
      {shareState === "failed" ? (
        <ReadNotice
          testID={`video.highlights.reviewFailed.${reelId}`}
          title={t("mobile.development.state.reviewFailed")}
          error={review.error}
          onRetry={() => void review.refetch()}
        />
      ) : null}
      {!online ? (
        <Text
          testID={`video.highlights.offline.${reelId}`}
          accessibilityLiveRegion="polite"
          className="font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </View>
  );
}
