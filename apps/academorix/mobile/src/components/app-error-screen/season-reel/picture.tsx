import type { SeasonReelPicture } from "@academorix/api";
import { Text, View } from "react-native";

import { DisplayNum, Eyebrow } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The shared picture (board frame 10, "A picture, not the reel"): numbers only. It is exactly what
 * leaves the phone, built from the server's `picture` (academy, season, sessions, medals): no name,
 * team, opponent, place or photo can be drawn into it. Static, so the snapshot is never half drawn.
 */
export function SeasonReelPictureCard({ picture }: { picture: SeasonReelPicture }) {
  const { t } = useI18n();
  return (
    <View
      testID="seasonReel.picture"
      className="gap-3 rounded-md border border-border bg-surface p-5"
    >
      <Eyebrow>{picture.academyName}</Eyebrow>
      <Text className="font-heading text-2xl text-foreground">{picture.seasonName}</Text>
      <View className="flex-row gap-6">
        <View className="gap-0.5">
          <DisplayNum>{picture.sessions}</DisplayNum>
          <Text className="font-body text-sm text-muted">
            {t("mobile.seasonReel.picture.sessions", { count: picture.sessions })}
          </Text>
        </View>
        <View className="gap-0.5">
          <DisplayNum>{picture.medals}</DisplayNum>
          <Text className="font-body text-sm text-muted">
            {t("mobile.seasonReel.picture.medals", { count: picture.medals })}
          </Text>
        </View>
      </View>
    </View>
  );
}
