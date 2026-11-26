import type { VideoIdentityView, VideoIdentities } from "@academorix/api";
import { useMatchIdentities, useSetTrackIdentity, useVideoMatch } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Check, Lock } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { QueryState } from "@/components/ui/screen";
import { DataNum } from "@/components/ui/typography";
import {
  canConfirmPick,
  DEFAULT_CONFIDENCE_THRESHOLD,
  initialPick,
  inHundred,
  numberReading,
  sheetOptions,
  type SheetOption,
} from "@/components/video/video-review";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/**
 * "Who wears #14?": native formSheet route (design board VideoPhone, board 1). The coach picks
 * which player of the squad wore the number the analysis read; a player without a video analysis
 * consent is listed but can't be picked. Nobody is recognised by face: the coach decides, the
 * server checks it (consent, the match still in review) and answers. Route params: fixtureId,
 * matchId, trackId. The identities read is the one the match screen already holds.
 */
export default function VideoWhoRoute() {
  const { t } = useI18n();
  const { matchId, trackId } = useLocalSearchParams<{
    fixtureId: string;
    matchId: string;
    trackId: string;
  }>();
  const q = useMatchIdentities(matchId as Id<"videoMatch">);
  const match = useVideoMatch(matchId as Id<"videoMatch">);
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.video.review.sheetTitleNoNumber"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.7, 0.95],
          sheetGrabberVisible: true,
          headerShown: false,
        }}
      />
      <QueryState query={q} title={t("mobile.queryState.title.videoWho")}>
        {(d) => {
          const track = d.identities.find((x) => x.trackId === trackId);
          if (!track) return <Missing />;
          return (
            <WhoSheet
              matchId={matchId as Id<"videoMatch">}
              track={track}
              roster={d.roster}
              threshold={match.data?.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD}
            />
          );
        }}
      </QueryState>
    </>
  );
}

function Missing() {
  const { t } = useI18n();
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-background p-6">
      <Text className="text-center font-body text-base text-muted">
        {t("mobile.video.review.gone")}
      </Text>
      <Button
        variant="secondary"
        testID="videoWho.close"
        accessibilityLabel={t("mobile.video.review.cancel")}
        onPress={() => router.back()}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.video.review.cancel")}
        </Button.Label>
      </Button>
    </View>
  );
}

function WhoSheet({
  matchId,
  track,
  roster,
  threshold,
}: {
  matchId: Id<"videoMatch">;
  track: VideoIdentityView;
  roster: VideoIdentities["roster"];
  threshold: number;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const set = useSetTrackIdentity();
  const options = sheetOptions(track, roster);
  const [pick, setPick] = useState<string | null>(() => initialPick(track, options));
  const picked = options.find((o) => o.athleteId === pick);
  const reading = numberReading(track, threshold);
  const title =
    track.shirtNumber !== null
      ? t("mobile.video.review.sheetTitle", { number: track.shirtNumber })
      : t("mobile.video.review.sheetTitleNoNumber");
  const readLine =
    reading === "none"
      ? t("mobile.video.review.read.none")
      : t(
          reading === "unclear"
            ? "mobile.video.review.read.unclear"
            : "mobile.video.review.read.ok",
          {
            number: track.shirtNumber ?? 0,
            score: inHundred(track.numberConfidence),
          },
        );

  const confirm = async () => {
    if (!picked || !canConfirmPick(pick, options)) return;
    try {
      await set.mutateAsync({ id: matchId, trackId: track.trackId, athleteId: picked.athleteId });
      toastSuccess(toast, t("mobile.video.review.confirmed", { name: picked.name }));
      router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.video.review.confirmFailed"), e);
    }
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 p-6 pb-8"
      className="bg-background"
    >
      <View className="flex-row items-center justify-between gap-3">
        <Text
          accessibilityRole="header"
          className="flex-1 font-heading-semibold text-xl text-foreground"
        >
          {title}
        </Text>
        <Button
          variant="tertiary"
          size="sm"
          testID="videoWho.cancel"
          accessibilityLabel={t("mobile.video.review.cancel")}
          onPress={() => router.back()}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.video.review.cancel")}
          </Button.Label>
        </Button>
      </View>
      <Text className="font-body text-sm text-muted">{readLine}</Text>
      <View accessibilityRole="radiogroup" className="gap-2">
        {options.map((o) => (
          <OptionRow
            key={o.athleteId}
            option={o}
            selected={o.athleteId === pick}
            onPick={setPick}
          />
        ))}
      </View>
      <Text className="font-body text-xs text-muted">{t("mobile.video.review.noFace")}</Text>
      <Button
        variant="primary"
        testID="videoWho.confirm"
        isDisabled={!canConfirmPick(pick, options) || set.isPending}
        accessibilityLabel={
          picked
            ? t("mobile.video.review.confirm", { name: picked.name })
            : t("mobile.video.review.confirmNone")
        }
        onPress={() => void confirm()}
      >
        {set.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {picked
            ? t("mobile.video.review.confirm", { name: picked.name })
            : t("mobile.video.review.confirmNone")}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}

function OptionRow({
  option: o,
  selected,
  onPick,
}: {
  option: SheetOption;
  selected: boolean;
  onPick: (id: string) => void;
}) {
  const { t } = useI18n();
  const number = o.shirtNumber !== null ? String(o.shirtNumber) : "–";
  return (
    <Pressable
      testID={`videoWho.option.${o.athleteId}`}
      accessibilityRole="radio"
      accessibilityLabel={
        o.pickable
          ? `${o.name}, ${t("mobile.video.stats.shirt", { number })}`
          : `${o.name}. ${t("mobile.video.review.noConsent")}`
      }
      accessibilityState={{ selected, disabled: !o.pickable }}
      disabled={!o.pickable}
      onPress={() => {
        void Haptics.selectionAsync();
        onPick(o.athleteId);
      }}
      className={`min-h-14 flex-row items-center gap-3 rounded-md border px-3 py-2 active:opacity-70 ${
        selected ? "border-foreground bg-accent-soft" : "border-border bg-surface-secondary"
      } ${o.pickable ? "" : "opacity-60"}`}
    >
      <View className="h-8 min-w-8 items-center justify-center rounded-md bg-surface-tertiary px-1.5">
        <DataNum className="text-sm">{number}</DataNum>
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">{o.name}</Text>
        {o.pickable ? null : (
          <Text className="font-body text-xs text-muted">{t("mobile.video.review.noConsent")}</Text>
        )}
      </View>
      {o.pickable ? (
        selected ? (
          <Icon as={Check} size={20} color="foreground" strokeWidth={2.5} />
        ) : null
      ) : (
        <Icon as={Lock} size={16} color="muted" />
      )}
    </Pressable>
  );
}
