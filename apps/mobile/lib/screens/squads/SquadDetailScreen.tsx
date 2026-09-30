/**
 * Coach screens for squad management in mobile app.
 * Uses HeroUI Native components, Uniwind styling, and hooks from @academorix/api/react.
 */
import React from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, Button, Avatar, Badge, Divider, Chip, Spinner } from "@heroui/native";
import { sport, terminology, hasCapability, type SportKey } from "@academorix/domain";
import {
  useTeam,
  useRoster,
  useUpdateRole,
  useRemoveMember,
  useTeamAttendance,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/i18n";
import * as Haptics from "expo-haptics";

interface SquadDetailScreenProps {
  route: { params: { teamId: string } };
}

export function SquadDetailScreen({ route }: SquadDetailScreenProps) {
  const { teamId } = route.params;
  const navigation = useNavigation();
  const queryClient = useQueryClient();

  const { data: team, isLoading: teamLoading } = useTeam(teamId as Id<"team">);
  const { data: roster, isLoading: rosterLoading } = useRoster(teamId as Id<"team">);
  const { data: attendance } = useTeamAttendance(teamId as Id<"team">);

  const updateRole = useUpdateRole();
  const removeMember = useRemoveMember();

  const sportConfig = sport(team?.sportKey);
  const terms = terminology(team?.sportKey);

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
        <Text className="text-muted">Team not found</Text>
      </View>
    );
  }

  const handleUpdateRole = async (athleteId: Id<"athlete">, newRole: SquadRole) => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await updateRole.mutateAsync({ teamId: team.id, athleteId, newRole });
    queryClient.invalidateQueries({ queryKey: ["roster", teamId] });
  };

  const handleRemoveMember = async (athleteId: Id<"athlete">) => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await removeMember.mutateAsync({ teamId: team.id, athleteId });
    queryClient.invalidateQueries({ queryKey: ["roster", teamId] });
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4 gap-6">
      {/* Team header */}
      <Card className="p-6 bg-card">
        <View className="flex-row items-center gap-4">
          <View className="w-16 h-16 rounded-full bg-accent items-center justify-center">
            <Text className="text-3xl font-heading-bold text-accent-foreground">
              {team.name.charAt(0)}
            </Text>
          </View>
          <View className="flex-1">
            <Text className="text-2xl font-heading-bold text-foreground">{team.name}</Text>
            <View className="flex-row items-center gap-2 mt-1">
              <Chip size="sm" variant="flat">
                {team.sportKey}
              </Chip>
              {team.ageGroup && (
                <Chip size="sm" variant="flat" color="primary">
                  {team.ageGroup}
                </Chip>
              )}
              <Chip size="sm" variant="flat" color="secondary">
                {team.level}
              </Chip>
            </View>
          </View>
        </View>

        {/* Capacity */}
        <Divider className="my-4" />
        <View className="flex-row justify-between">
          <View>
            <Text className="text-sm text-muted">Roster Size</Text>
            <Text className="text-2xl font-heading-bold text-foreground">
              {roster?.length ?? 0}
              {team.capacity.maxAthletes && `/${team.capacity.maxAthletes}`}
            </Text>
          </View>
          {team.capacity.maxTrialists !== null && (
            <View>
              <Text className="text-sm text-muted">Trialists</Text>
              <Text className="text-2xl font-heading-bold text-foreground">
                {roster?.filter((m) => m.role === "trialist").length ?? 0}/
                {team.capacity.maxTrialists}
              </Text>
            </View>
          )}
        </View>
      </Card>

      {/* Attendance summary */}
      {attendance && (
        <Card className="p-6 bg-card">
          <Text className="text-lg font-heading-semibold text-foreground mb-3">
            Attendance (last 30 days)
          </Text>
          <View className="flex-row items-center gap-4">
            <View className="flex-1">
              <View className="h-3 bg-muted rounded-full overflow-hidden">
                <View
                  className="h-full bg-accent"
                  style={{ width: `${attendance.averageAttendanceRate * 100}%` }}
                />
              </View>
              <Text className="text-sm text-muted mt-1">
                {Math.round(attendance.averageAttendanceRate * 100)}% average
              </Text>
            </View>
            {attendance.athletesBelowThreshold.length > 0 && (
              <Badge color="warning">{attendance.athletesBelowThreshold.length} below 80%</Badge>
            )}
          </View>
        </Card>
      )}

      {/* Roster */}
      <View>
        <View className="flex-row items-center justify-between mb-3">
          <Text className="text-lg font-heading-semibold text-foreground">
            {terms.squad} ({roster?.length ?? 0})
          </Text>
          <Button size="sm" variant="flat">
            Add Member
          </Button>
        </View>

        {roster?.map((member) => (
          <Card key={member.athleteId} className="p-4 mb-2 bg-card">
            <View className="flex-row items-center gap-3">
              {/* Avatar */}
              <Avatar
                size="lg"
                name={`${member.firstName} ${member.lastName}`}
                src={member.avatarUrl}
              />

              {/* Info */}
              <View className="flex-1">
                <View className="flex-row items-center gap-2">
                  <Text className="text-base font-semibold text-foreground">
                    {member.firstName} {member.lastName}
                  </Text>
                  {member.role === "captain" && (
                    <Badge color="success" size="sm">
                      Captain
                    </Badge>
                  )}
                  {member.role === "trialist" && (
                    <Badge color="primary" size="sm">
                      Trialist
                    </Badge>
                  )}
                </View>

                <View className="flex-row items-center gap-2 mt-1">
                  {member.jerseyNumber && (
                    <Text className="text-sm text-muted">#{member.jerseyNumber}</Text>
                  )}
                  {member.position && (
                    <Text className="text-sm text-muted">• {member.position}</Text>
                  )}
                </View>
              </View>

              {/* Actions */}
              <Pressable
                onPress={() => handleUpdateRole(member.athleteId, "captain")}
                className="p-2"
              >
                <Text className="text-accent text-sm">Make Captain</Text>
              </Pressable>
            </View>
          </Card>
        ))}
      </View>
    </ScrollView>
  );
}

export function AttendanceScreen({ route }: SquadDetailScreenProps) {
  const { teamId } = route.params;
  const { data: roster } = useRoster(teamId as Id<"team">);
  const individualAttendance = useQueries({
    queries: (roster ?? []).map((member) => ({
      queryKey: ["attendance", teamId, member.athleteId],
      queryFn: () => api.getAttendanceStats(teamId, member.athleteId),
    })),
  });

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4">
      {roster?.map((member, idx) => {
        const stats = individualAttendance[idx]?.data;
        const alertLevel = stats ? getAttendanceAlert(stats.attendanceRate) : "none";

        return (
          <Card key={member.athleteId} className="p-4 mb-3 bg-card">
            <View className="flex-row items-center gap-3">
              <Avatar size="md" name={`${member.firstName} ${member.lastName}`} />
              <View className="flex-1">
                <Text className="text-base font-semibold text-foreground">
                  {member.firstName} {member.lastName}
                </Text>
                <View className="flex-row items-center gap-3 mt-1">
                  <Text className="text-sm text-muted">
                    {stats ? Math.round(stats.attendanceRate * 100) : "—"}% attendance
                  </Text>
                  {alertLevel !== "none" && (
                    <Badge color={alertLevel === "critical" ? "danger" : "warning"}>
                      {alertLevel}
                    </Badge>
                  )}
                </View>
              </View>
            </View>
          </Card>
        );
      })}
    </ScrollView>
  );
}
