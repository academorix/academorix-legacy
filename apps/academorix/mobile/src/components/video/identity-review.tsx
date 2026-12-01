import type { VideoIdentityView } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, TriangleAlert } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Card } from "@/src/components/ui/section";
import { DataNum } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { confirmReason, tracksToConfirm } from "./video-review";

/*
 * The coach's "who is who" review on the match video screen (design board VideoPhone, board 1):
 * a banner counting the shirt numbers still to confirm, and one row per track with the server's
 * suggestion. A row opens the "Who wears #N?" form sheet (`app/match/[fixtureId]/video-who`).
 * Nobody is recognised by face: a track is a shirt number the analysis read, and the coach decides
 * who it is. The server decides who may confirm; this only shows what it answered.
 */

/** Opens the "Who wears #N?" sheet for one track. */
export const openWhoWears = (fixtureId: string, matchId: string, trackId: string) =>
  router.push({
    pathname: "/match/[fixtureId]/video-who",
    params: { fixtureId, matchId, trackId },
  });

export function IdentityReview({
  fixtureId,
  matchId,
  identities,
  threshold,
}: {
  fixtureId: Id<"fixture">;
  matchId: Id<"videoMatch">;
  identities: readonly VideoIdentityView[];
  threshold: number;
}) {
  const { t } = useI18n();
  const todo = tracksToConfirm(identities);
  if (todo.length === 0) return null;
  return (
    <View className="gap-3">
      <View
        testID="videoReview.banner"
        accessible
        accessibilityRole="alert"
        accessibilityLabel={t("mobile.video.review.banner", { count: todo.length })}
        className="flex-row items-center gap-3 rounded-md border border-warning bg-warning-soft p-4"
      >
        <Icon as={TriangleAlert} size={20} color="warning-soft-foreground" />
        <Text className="flex-1 font-body-semibold text-sm text-foreground">
          {t("mobile.video.review.banner", { count: todo.length })}
        </Text>
        <View className="min-w-7 items-center rounded-md bg-warning px-2 py-1">
          <DataNum className="text-sm text-ink">{todo.length}</DataNum>
        </View>
      </View>
      <Card className="gap-0 p-0">
        {todo.map((x, i) => (
          <TrackRow
            key={x.trackId}
            fixtureId={fixtureId}
            matchId={matchId}
            identity={x}
            threshold={threshold}
            last={i === todo.length - 1}
          />
        ))}
      </Card>
    </View>
  );
}

function TrackRow({
  fixtureId,
  matchId,
  identity: x,
  threshold,
  last,
}: {
  fixtureId: Id<"fixture">;
  matchId: Id<"videoMatch">;
  identity: VideoIdentityView;
  threshold: number;
  last: boolean;
}) {
  const { t } = useI18n();
  const reason = confirmReason(x, threshold);
  const title = x.suggestedName
    ? t("mobile.video.review.looksLike", { name: x.suggestedName })
    : t("mobile.video.review.whoIsThis");
  const caption =
    reason === "number" ? t("mobile.video.review.byNumber") : t("mobile.video.review.checkNumber");
  const number = x.shirtNumber !== null ? String(x.shirtNumber) : "–";
  const label = [
    x.shirtNumber !== null
      ? t("mobile.video.stats.shirt", { number: x.shirtNumber })
      : t("mobile.video.stats.noNumber"),
    title,
    caption,
  ].join(", ");
  return (
    <PressableFeedback
      testID={`videoReview.track.${x.trackId}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t("mobile.video.review.openHint")}
      onPress={() => {
        void Haptics.selectionAsync();
        openWhoWears(fixtureId, matchId, x.trackId);
      }}
      className={`min-h-14 flex-row items-center gap-3 px-4 py-3 ${
        last ? "" : "border-b border-separator"
      }`}
    >
      <PressableFeedback.Highlight />
      <View className="h-8 min-w-8 items-center justify-center rounded-md bg-surface-secondary px-1.5">
        <DataNum className="text-sm">{number}</DataNum>
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-base text-foreground">{title}</Text>
        <Text className="font-body text-sm text-muted">{caption}</Text>
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
