/**
 * Athlete match-day view for mobile app.
 * Shows upcoming fixtures, results, and match events.
 */
import React from "react";
import { View, Text, ScrollView } from "react-native";
import { Card, Chip, Separator, Spinner } from "heroui-native";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { sport, terminology, type SportKey, type Id } from "@academorix/domain";
import { useApi, useTeam } from "@academorix/api/react";

interface MatchDayScreenProps {
  route: { params: { teamId: string; athleteId?: string } };
}

export function MatchDayScreen({ route }: MatchDayScreenProps) {
  const { teamId, athleteId } = route.params;
  const api = useApi();

  const { data: team, isLoading: teamLoading } = useTeam(teamId as Id<"team">);

  const sportConfig = sport(team?.team?.sportKey ?? "football");
  const terms = terminology(team?.team?.sportKey ?? "football");

  if (teamLoading) {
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

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4 gap-6">
      <Text className="text-2xl font-heading-bold text-foreground">{terms.events}</Text>

      <Card className="p-6 bg-card">
        <Text className="text-base text-foreground">
          Match fixtures and results will appear here.
        </Text>
        <Text className="text-sm text-muted mt-2">
          This screen requires competition management features.
        </Text>
      </Card>
    </ScrollView>
  );
}

export function MatchEventList({ matchId }: { matchId: Id<"event"> }) {
  return (
    <View className="bg-card rounded-lg p-4">
      <Text className="text-lg font-heading-semibold text-foreground mb-3">Match Events</Text>
      <Text className="text-sm text-muted">Match events will appear here.</Text>
    </View>
  );
}
