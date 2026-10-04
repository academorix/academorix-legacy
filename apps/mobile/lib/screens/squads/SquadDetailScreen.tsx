/**
 * Coach screens for squad management in mobile app.
 * Uses HeroUI Native components, Uniwind styling, and hooks from @academorix/api/react.
 */
import React from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Card, Button, Avatar, Chip, Separator, Spinner } from "heroui-native";
import { sport, terminology, type SportKey, type Id } from "@academorix/domain";
import {
  useTeam,
  useAdminRosters,
  useUpdateRosterEntry,
  useRemoveFromRoster,
  useApi,
} from "@academorix/api/react";
import * as Haptics from "expo-haptics";

import { useI18n } from "@/lib/i18n";

interface SquadDetailScreenProps {
  route: { params: { teamId: string } };
}

export function SquadDetailScreen({ route }: SquadDetailScreenProps) {
  const { teamId } = route.params;
  const api = useApi();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const { data: team, isLoading: teamLoading } = useTeam(teamId as Id<"team">);
  const { data: rosterData, isLoading: rosterLoading } = useAdminRosters(null);

  const updateRole = useUpdateRosterEntry();
  const removeMember = useRemoveFromRoster();

  const sportConfig = sport(team?.team?.sportKey ?? "football");
  const terms = terminology(team?.team?.sportKey ?? "football");

  if (teamLoading || rosterLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <Spinner size="lg" />
      </View>
    );
  }

  if (!team) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <Text className="text-muted">{t("mobile.squads.teamNotFound")}</Text>
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4 gap-6">
      {/* Team header */}
      <Card className="p-6 bg-card">
        <View className="flex-row items-center gap-4">
          <View className="w-16 h-16 rounded-full bg-accent items-center justify-center">
            <Text className="text-3xl font-heading-bold text-accent-foreground">
              {team.team.name.charAt(0)}
            </Text>
          </View>
          <View className="flex-1">
            <Text className="text-2xl font-heading-bold text-foreground">{team.team.name}</Text>
            <View className="flex-row items-center gap-2 mt-1">
              <Chip size="sm" variant="bordered">
                {team.team.sportKey}
              </Chip>
              {team.team.ageGroup && (
                <Chip size="sm" variant="bordered">
                  {team.team.ageGroup}
                </Chip>
              )}
              <Chip size="sm" variant="bordered">
                {team.team.level}
              </Chip>
            </View>
          </View>
        </View>

        {/* Capacity */}
        <Separator className="my-4" />
        <View className="flex-row justify-between">
          <View>
            <Text className="text-sm text-muted">{t("mobile.squads.detail.rosterSize")}</Text>
            <Text className="text-2xl font-heading-bold text-foreground">
              {team.roster.length}
              {team.team.capacity.maxAthletes && `/${team.team.capacity.maxAthletes}`}
            </Text>
          </View>
          {team.team.capacity.maxTrialists !== null && (
            <View>
              <Text className="text-sm text-muted">{t("mobile.squads.detail.trialists")}</Text>
              <Text className="text-2xl font-heading-bold text-foreground">
                {team.roster.filter((m: any) => m.role === "trialist").length}/
                {team.team.capacity.maxTrialists}
              </Text>
            </View>
          )}
        </View>
      </Card>

      {/* Roster */}
      <View>
        <View className="flex-row items-center justify-between mb-3">
          <Text className="text-lg font-heading-semibold text-foreground">
            {terms.squad} ({team.roster.length})
          </Text>
          <Button size="sm" variant="bordered">
            {t("mobile.squads.detail.addMember")}
          </Button>
        </View>

        {team.roster.map((member: any) => (
          <Card key={member.athlete.id} className="p-4 mb-2 bg-card">
            <View className="flex-row items-center gap-3">
              <Avatar size="lg" src={member.athlete.photoUrl} />
              <View className="flex-1">
                <View className="flex-row items-center gap-2">
                  <Text className="text-base font-semibold text-foreground">
                    {member.athlete.firstName} {member.athlete.lastName}
                  </Text>
                  {member.enrollment.squadRole === "captain" && (
                    <Chip size="sm" color="success">
                      {t("mobile.labels.squadRole.captain")}
                    </Chip>
                  )}
                  {member.enrollment.squadRole === "trialist" && (
                    <Chip size="sm">{t("mobile.labels.squadRole.trialist")}</Chip>
                  )}
                </View>

                <View className="flex-row items-center gap-2 mt-1">
                  {member.enrollment.jerseyNumber && (
                    <Text className="text-sm text-muted">#{member.enrollment.jerseyNumber}</Text>
                  )}
                  {member.enrollment.position && (
                    <Text className="text-sm text-muted">• {member.enrollment.position}</Text>
                  )}
                </View>
              </View>
            </View>
          </Card>
        ))}
      </View>
    </ScrollView>
  );
}

export function AttendanceScreen({ route }: SquadDetailScreenProps) {
  const { teamId } = route.params;
  const { t } = useI18n();
  const { data: team } = useTeam(teamId as Id<"team">);

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4">
      <Text className="text-lg font-heading-semibold text-foreground mb-4">
        {t("mobile.squads.detail.attendanceNote")}
      </Text>
      {team?.roster.map((member: any) => (
        <Card key={member.athlete.id} className="p-4 mb-3 bg-card">
          <View className="flex-row items-center gap-3">
            <Avatar size="md" src={member.athlete.photoUrl} />
            <View className="flex-1">
              <Text className="text-base font-semibold text-foreground">
                {member.athlete.firstName} {member.athlete.lastName}
              </Text>
              {member.attendanceRate !== null && (
                <Text className="text-sm text-muted">
                  {t("mobile.squads.detail.attendanceRate", {
                    rate: Math.round(member.attendanceRate),
                  })}
                </Text>
              )}
            </View>
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}
