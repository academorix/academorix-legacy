import type { TeamRef } from "@academorix/api";
import type { SquadRole } from "@academorix/domain";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/src/components/brand/pictogram";
import { programmeTone } from "@/src/components/brand/programme-tone";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { programmeOf, sportPictogram } from "@/src/functions/programme.function";

const ROLE_KEY: Record<SquadRole, AcademorixMessageKey | null> = {
  player: null,
  captain: "mobile.labels.squadRole.captain",
  trialist: "mobile.labels.squadRole.trialist",
};

/**
 * The athlete's team: a stripe row in the team's programme (kit tile with the jersey number, or the
 * sport's pictogram), name, squad word, sport and age group, the role pill; opens the team screen.
 * Wording from the registry.
 */
export function TeamCard({
  team,
  squadRole,
  jerseyNumber,
}: {
  team: TeamRef;
  squadRole: SquadRole;
  jerseyNumber: number | null;
}) {
  const { t } = useI18n();
  const cfg = localizedSport(t, team.sportKey);
  const roleKey = ROLE_KEY[squadRole];
  const role = roleKey ? t(roleKey) : null;
  const tone = programmeTone(team.sportKey);
  return (
    <StripeRow
      testID={`athlete.home.team.${team.id}`}
      programme={programmeOf(team.sportKey)}
      title={team.name}
      subtitle={`${cfg.terminology.squad} · ${cfg.name} · ${team.ageGroup}`}
      accessibilityLabel={`${cfg.terminology.squad} ${team.name}, ${cfg.name}, ${team.ageGroup}${role ? `, ${role}` : ""}`}
      onPress={() => router.push({ pathname: "/teams/[id]", params: { id: team.id } })}
      leading={
        <View
          className={`size-12 items-center justify-center rounded-md ${tone.soft}`}
          style={{ borderCurve: "continuous" }}
        >
          {jerseyNumber !== null ? (
            <Text
              className={`font-display text-2xl ${tone.onSoft}`}
              style={{ fontVariant: ["tabular-nums"] }}
              maxFontSizeMultiplier={1.4}
            >
              {String(jerseyNumber)}
            </Text>
          ) : (
            <Pictogram name={sportPictogram(team.sportKey)} size={32} />
          )}
        </View>
      }
      trailing={
        <View className="flex-row items-center gap-2">
          {role ? <Pill label={role} tone="accent" /> : null}
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
  );
}
