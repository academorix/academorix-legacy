import { useMyTeams, useTeamMedicalStatus } from "@academorix/api/react";
import { router } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";

import { splitName } from "@/src/components/safety/labels";
import { LinkRow, RowGroup } from "@/src/components/safety/link-row";
import {
  TEAM_STATUS_FILTERS,
  matchesTeamFilter,
  type TeamStatusFilter,
} from "@/src/components/safety/medical-read-reason-model";
import { ChoiceGroup } from "@/src/components/ui/choice-group";
import { Empty } from "@/src/components/ui/empty";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { Face } from "@/src/components/ui/staff-avatar";

import { CLEARANCE_WORD, INJURY_WORD, STATUS_TONE } from "@/src/components/care/medical-labels";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * Team medical status — coaches. Status words only (available / injured / cleared, and
 * whether a pre-participation clearance is in date); the same words drive Coach Studio's
 * availability. Opening a player shows the emergency view only inside a session window.
 * ACA-3500 (board MobileSafetyMedical frame 8): "Statuses only" and a status filter (any, injured,
 * expired clearance) over the server's own words.
 */
export default function TeamMedical() {
  const { t } = useI18n();
  const teams = useMyTeams();
  const [teamId, setTeamId] = useState<string | null>(null);
  const current = teamId ?? teams.data?.[0]?.team.id ?? null;
  const status = useTeamMedicalStatus(current);
  const [filter, setFilter] = useState<TeamStatusFilter>("any");
  return (
    <Screen onRefresh={() => status.refetch()}>
      <Text className="px-1 font-body text-sm text-muted">
        {t("mobile.medicalAccess.team.subtitle")}
      </Text>
      {(teams.data?.length ?? 0) > 1 ? (
        // A searchable picker, not a wrap of chips (M4).
        <SearchableSelect
          clearable={false}
          label={t("mobile.picker.team")}
          options={teams.data!.map((tm) => ({ value: tm.team.id, label: tm.team.name }))}
          value={current}
          onChange={(id) => {
            if (id) setTeamId(id);
          }}
        />
      ) : null}
      <ChoiceGroup
        label={t("mobile.medicalAccess.team.filter")}
        testIDPrefix="medical.team.filter"
        options={TEAM_STATUS_FILTERS.map((f) => ({ value: f.value, label: t(f.label) }))}
        value={filter}
        onChange={(v) => setFilter(TEAM_STATUS_FILTERS.find((f) => f.value === v)?.value ?? "any")}
      />
      <QueryState query={status} title={t("mobile.queryState.title.medicalTeam")}>
        {(rows) =>
          rows.length && !rows.some((r) => matchesTeamFilter(r, filter)) ? (
            <Empty
              compact
              calm
              pictogram="athlete"
              testID="medical.team.noMatch"
              title={t("mobile.medicalAccess.team.noMatch")}
            />
          ) : rows.length ? (
            <RowGroup>
              {rows
                .filter((r) => matchesTeamFilter(r, filter))
                .sort(
                  (a, b) =>
                    Number(b.status.status !== "available") -
                      Number(a.status.status !== "available") || a.name.localeCompare(b.name),
                )
                .map((r, i) => (
                  <LinkRow
                    key={r.athleteId}
                    testID={`medical.team.${r.athleteId}`}
                    first={i === 0}
                    leading={
                      <Face
                        kind="athlete"
                        size="base"
                        {...splitName(r.name)}
                        seed={r.athleteId}
                        avatar={r.avatar}
                      />
                    }
                    title={r.name}
                    detail={r.status.note ?? t(CLEARANCE_WORD[r.clearance].labelKey)}
                    trailing={
                      <Pill
                        rowHeight
                        label={t(INJURY_WORD[r.status.status])}
                        tone={STATUS_TONE[r.status.status]}
                      />
                    }
                    onPress={() => router.push(`/medical/${r.athleteId}`)}
                  />
                ))}
            </RowGroup>
          ) : (
            <Empty
              calm
              illustration="team-pennant"
              testID="medical.team.empty"
              title={t("mobile.medical.team.empty")}
            />
          )
        }
      </QueryState>
    </Screen>
  );
}
