import type { TeamRef } from "@academorix/api";
import type { SquadRole } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { ProgrammeTag } from "@/components/brand/programme-tag";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { DisplayNum } from "@/components/ui/typography";
import { localizedSport } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { sportPictogram } from "@/lib/programme";

const ROLE_KEY: Record<SquadRole, AcademorixMessageKey | null> = {
  player: null,
  captain: "mobile.labels.squadRole.captain",
  trialist: "mobile.labels.squadRole.trialist",
};

/** The athlete's team: name, age group; opens the team screen. Wording from the registry. */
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
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${cfg.terminology.squad} ${team.name}, ${cfg.name}, ${team.ageGroup}${role ? `, ${role}` : ""}`}
      onPress={() => router.push({ pathname: "/teams/[id]", params: { id: team.id } })}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4"
    >
      <View className="size-12 items-center justify-center rounded-md bg-surface-secondary">
        {jerseyNumber !== null ? (
          <DisplayNum className="text-2xl">{jerseyNumber}</DisplayNum>
        ) : (
          <Pictogram name={sportPictogram(team.sportKey)} size={32} />
        )}
      </View>
      <View className="flex-1 gap-0.5">
        <ProgrammeTag sportKey={team.sportKey} />
        <Text numberOfLines={1} className="font-heading-semibold text-base text-foreground">
          {team.name}
        </Text>
        <Text className="font-body text-sm text-muted">
          {cfg.terminology.squad} · {cfg.name} · {team.ageGroup}
        </Text>
      </View>
      {role ? <Pill label={role} tone="accent" /> : null}
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
