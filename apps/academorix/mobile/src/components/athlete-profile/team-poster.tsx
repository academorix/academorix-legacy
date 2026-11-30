import type { TeamDetail } from "@academorix/api";
import { MapPin } from "lucide-react-native";
import { Text, View } from "react-native";

import { LEVEL_KEY } from "@/src/components/coach/labels";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { MediaStage } from "@/src/components/ui/media-stage";
import { Card } from "@/src/components/ui/section";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useT } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * The team page's poster (map: MobileFamilyChild 2, 11): the team in its programme tone, the sport,
 * age group and level above its name. Words come from what the server returned; the sport's name
 * comes from the sport registry.
 */
export function TeamPoster({ d, index }: { d: TeamDetail; index: number }) {
  const t = useT();
  const { team } = d;
  const cfg = localizedSport(t, team.sportKey);
  return (
    <HeroPoster
      testID="team.poster"
      index={index}
      programme={team.sportKey}
      eyebrow={`${cfg.name} · ${team.ageGroup} · ${t(LEVEL_KEY[team.level])}`}
      title={team.name}
    />
  );
}

/**
 * Where the team plays and in which season. A venue picture sits on a stage above the lines, but
 * only when the server gives one (`venueImageUrl`): no facility photo field exists on the team
 * today, so callers pass nothing and the card shows the branch name and the season only.
 */
export function TeamVenue({
  branchName,
  seasonName,
  sportKey,
  venueImageUrl,
}: {
  branchName: string;
  seasonName: string;
  sportKey: string;
  venueImageUrl?: string | null;
}) {
  const t = useT();
  return (
    <Card className="gap-3 overflow-hidden p-0">
      {venueImageUrl ? (
        <MediaStage
          testID="team.venue.picture"
          ratio="16:9"
          label={t("mobile.athleteProfile.team.venuePicture", { name: branchName })}
          uri={venueImageUrl}
          programme={programmeOf(sportKey)}
          scrim
        />
      ) : null}
      <View className="flex-row flex-wrap gap-x-4 gap-y-1 p-4">
        <View className="flex-row items-center gap-1.5">
          <Icon as={MapPin} size={14} color="muted" />
          <Text className="font-body-semibold text-sm text-foreground">{branchName}</Text>
        </View>
        <Text className="font-body text-sm text-muted">
          {t("mobile.coach.team.season", { name: seasonName })}
        </Text>
      </View>
    </Card>
  );
}
