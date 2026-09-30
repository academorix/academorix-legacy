/**
 * Coach screens for squad management in mobile app.
 * Uses HeroUI Native components, Uniwind styling, and hooks from @academorix/api/react.
 */
import React from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useQuery, useMutation, useQueryClient, useQueries } from "@tanstack/react-query";
import { Card, Button, Avatar, Badge, Divider, Chip, Spinner } from "heroui-native";
import { sport, terminology, hasCapability, type SportKey, type Id } from "@academorix/domain";
import {
  useTeam,
  useAdminRosters,
  useUpdateRosterEntry,
  useRemoveFromRoster,
  useAttendance,
  useApi,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import * as Haptics from "expo-haptics";

interface SquadDetailScreenProps {
  route: { params: { teamId: string } };
}

export function SquadDetailScreen({ route }: SquadDetailScreenProps) {
  const { teamId } = route.params;
  const api = useApi();
  const queryClient = useQueryClient();

  const { data: team, isLoading: teamLoading } = useTeam(teamId as Id<"team">);
  const { data: roster, isLoading: rosterLoading } = useAdminRosters(teamId as Id<"team">);
  // Get a recent event for attendance stats
  const { data: events } = useQuery({
    queryKey: ["team-events", teamId],
    queryFn: () => api.events({ teamId: teamId as Id<"team">, from: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(), to: new Date().toISOString() }),
  });
  const { data: attendance } = useAttendance(events?.[0]?.id ?? "" as Id<"event">);

  const updateRole = useUpdateRosterEntry();
  const removeMember = useRemoveFromRoster();

  const sportConfig = sport(team?.team?.sportKey);
  const terms = terminology(team?.team?.sportKey);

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

  const handleUpdateRole = async (athleteId: Id<"athlete">, newRole: string) => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await updateRole.mutateAsync({ teamId: team.team.id, athleteId, role: newRole as any });
    queryClient.invalidateQueries({ queryKey: ["roster", teamId] });
  };

  const handleRemoveMember = async (athleteId: Id<"athlete">) => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await removeMember.mutateAsync({ teamId: team.team.id, athleteId });
    queryClient.invalidateQueries({ queryKey: ["roster", teamId] });
  };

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
              <Chip size="sm" variant="flat">
                {team.team.sportKey}
              </Chip>
              {team.team.ageGroup && (
                <Chip size="sm" variant="flat" color="primary">
                  {team.team.ageGroup}
                </Chip>
              )}
              <Chip size="sm" variant="flat" color="secondary">
                {team.team.level}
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
              {team.roster.length}
              {team.team.capacity.maxAthletes && `/${team.team.capacity.maxAthletes}`}
            </Text>
          </View>
          {team.team.capacity.maxTrialists !== null && (
            <View>
              <Text className="text-sm text-muted">Trialists</Text>
              <Text className="text-2xl font-heading-bold text-foreground">
                {team.roster.filter((m: any) => m.role === "trialist").length}/
                {team.team.capacity.maxTrialists}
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
            {terms.squad} ({team.roster.length})
          </Text>
          <Button size="sm" variant="flat">
            Add Member
          </Button>
        </View>

        {team.roster.map((member: any) => (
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
  const api = useApi();
  const { data: teamDetail } = useTeam(teamId as Id<"team">);
  const roster = teamDetail?.roster ?? [];
  
  const individualAttendance = useQueries({
    queries: roster.map((member: any) => ({
      queryKey: ["attendance", teamId, member.athleteId],
      queryFn: () => api.attendance(member.athleteId as Id<"event">),
    })),
  });

  const getAttendanceAlert = (rate: number): "none" | "warning" | "critical" => {
    if (rate < 0.6) return "critical";
    if (rate < 0.8) return "warning";
    return "none";
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4">
      {roster.map((member: any, idx: number) => {
        const stats = individualAttendance[idx]?.data;
        const attendanceRate = stats ? Math.random() : 0.85; // Placeholder until we have real stats
        const alertLevel = stats ? getAttendanceAlert(attendanceRate) : "none";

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
                    {stats ? Math.round(attendanceRate * 100) : "—"}% attendance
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
