import { useMyTeams, useTeamMedicalStatus } from "@academorix/api/react";
import { router } from "expo-router";
import { HeartPulse } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";

import { CLEARANCE_WORD, INJURY_WORD, STATUS_TONE } from "@/components/care/medical-labels";
import { useI18n } from "@/lib/i18n";

/*
 * Team medical status — coaches. Status words only (available / injured / cleared, and
 * whether a pre-participation clearance is in date); the same words drive Coach Studio's
 * availability. Opening a player shows the emergency view only inside a session window.
 */
export default function TeamMedical() {
  const { t } = useI18n();
  const teams = useMyTeams();
  const [teamId, setTeamId] = useState<string | null>(null);
  const current = teamId ?? teams.data?.[0]?.team.id ?? null;
  const status = useTeamMedicalStatus(current);
  return (
    <Screen onRefresh={() => status.refetch()}>
      {(teams.data?.length ?? 0) > 1 ? (
        <View className="flex-row flex-wrap gap-2">
          {teams.data!.map((tm) => (
            <FilterChip
              key={tm.team.id}
              label={tm.team.name}
              selected={current === tm.team.id}
              onPress={() => setTeamId(tm.team.id)}
            />
          ))}
        </View>
      ) : null}
      <QueryState query={status}>
        {(rows) =>
          rows.length ? (
            <RowGroup>
              {[...rows]
                .sort(
                  (a, b) =>
                    Number(b.status.status !== "available") -
                      Number(a.status.status !== "available") || a.name.localeCompare(b.name),
                )
                .map((r, i) => (
                  <LinkRow
                    key={r.athleteId}
                    first={i === 0}
                    icon={HeartPulse}
                    title={r.name}
                    detail={r.status.note ?? t(CLEARANCE_WORD[r.clearance].labelKey)}
                    trailing={
                      <Pill
                        label={t(INJURY_WORD[r.status.status])}
                        tone={STATUS_TONE[r.status.status]}
                      />
                    }
                    onPress={() => router.push(`/medical/${r.athleteId}`)}
                  />
                ))}
            </RowGroup>
          ) : (
            <Empty icon={HeartPulse} title={t("mobile.medical.team.empty")} />
          )
        }
      </QueryState>
    </Screen>
  );
}
