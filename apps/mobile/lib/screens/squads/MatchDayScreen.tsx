/**
 * Athlete match-day view for mobile app.
 * Shows upcoming fixtures, results, and match events.
 */
import React from "react";
import { View, Text, ScrollView } from "react-native";
import { Card, Button, Divider, Chip, Avatar, Badge, Spinner } from "heroui-native";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { sport, terminology, type SportKey } from "@academorix/domain";
import type { Id } from "@academorix/domain";
import { useApi } from "@academorix/api/react";

interface MatchDayScreenProps {
  route: { params: { teamId: string; athleteId?: string } };
}

export function MatchDayScreen({ route }: MatchDayScreenProps) {
  const { teamId, athleteId } = route.params;
  const api = useApi();

  const { data: fixtures, isLoading } = useQuery({
    queryKey: ["match-fixtures", teamId, athleteId],
    queryFn: () => api.getMatchFixtures(teamId as Id<"team">, athleteId as Id<"athlete">),
  });

  const { data: team } = useQuery({
    queryKey: ["team", teamId],
    queryFn: () => api.getTeam(teamId as Id<"team">),
  });

  const sportConfig = sport(team?.sportKey);
  const terms = terminology(team?.sportKey);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <Spinner size="lg" />
      </View>
    );
  }

  const upcomingFixtures = fixtures?.filter((f: any) => f.status === "scheduled" || f.status === "live");
  const completedFixtures = fixtures?.filter((f: any) => f.status === "completed");

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4 gap-6">
      <Text className="text-2xl font-heading-bold text-foreground">{terms.events}</Text>

      {/* Upcoming fixtures */}
      <View>
        <Text className="text-lg font-heading-semibold text-foreground mb-3">Upcoming</Text>
        {upcomingFixtures?.map((fixture: any) => (
          <MatchCard key={fixture.id} fixture={fixture} sportKey={team?.sportKey} />
        ))}
        {(!upcomingFixtures || upcomingFixtures.length === 0) && (
          <Text className="text-muted text-center py-8">No upcoming fixtures</Text>
        )}
      </View>

      <Divider />

      {/* Past fixtures */}
      <View>
        <Text className="text-lg font-heading-semibold text-foreground mb-3">Results</Text>
        {completedFixtures?.slice(0, 10).map((fixture: any) => (
          <MatchCard key={fixture.id} fixture={fixture} sportKey={team?.sportKey} />
        ))}
      </View>
    </ScrollView>
  );
}

function MatchCard({
  fixture,
  sportKey,
}: {
  fixture: {
    id: Id<"event">;
    opponent: string | null;
    homeAway: "home" | "away" | null;
    venue: string;
    startsAt: string;
    status: string;
    result: { ours: number; theirs: number; outcome: "win" | "loss" | "draw" } | null;
    round: number | null;
    competitionId: Id<"competition"> | null;
  };
  sportKey?: SportKey;
}) {
  const sportConfig = sport(sportKey ?? "football");
  const terms = terminology(sportKey ?? "football");
  const startTime = new Date(fixture.startsAt);
  const isLive = fixture.status === "live";
  const isCompleted = fixture.status === "completed";

  const outcomeColor =
    fixture.result?.outcome === "win"
      ? "success"
      : fixture.result?.outcome === "loss"
        ? "danger"
        : "primary";

  return (
    <Card className="p-5 mb-3 bg-card">
      {/* Header */}
      <View className="flex-row items-center justify-between mb-3">
        {fixture.round && (
          <Chip size="sm" variant="flat">
            Round {fixture.round}
          </Chip>
        )}
        {isLive && (
          <Badge color="danger" size="sm">
            ● LIVE
          </Badge>
        )}
      </View>

      {/* Match info */}
      <View className="flex-row items-center gap-4 mb-3">
        <View className="flex-1 items-center">
          <Text className="text-base font-semibold text-foreground">Us</Text>
        </View>

        {isCompleted ? (
          <View className="flex-row items-center gap-3">
            <Text className="text-3xl font-heading-bold text-foreground">
              {fixture.result?.ours}
            </Text>
            <Text className="text-lg text-muted">-</Text>
            <Text className="text-3xl font-heading-bold text-foreground">
              {fixture.result?.theirs}
            </Text>
          </View>
        ) : (
          <View className="flex-row items-center gap-2">
            <Chip size="lg" variant="flat">
              vs
            </Chip>
          </View>
        )}

        <View className="flex-1 items-center">
          <Text className="text-base font-semibold text-foreground">
            {fixture.opponent ?? "TBD"}
          </Text>
        </View>
      </View>

      {/* Result badge */}
      {isCompleted && fixture.result && (
        <View className="flex-row justify-center mb-3">
          <Badge color={outcomeColor}>{fixture.result.outcome.toUpperCase()}</Badge>
        </View>
      )}

      {/* Details */}
      <View className="flex-row items-center gap-4">
        <View className="flex-1">
          <Text className="text-sm text-muted">
            {fixture.homeAway === "home" ? "Home" : fixture.homeAway === "away" ? "Away" : ""}
          </Text>
          <Text className="text-sm text-muted">{fixture.venue}</Text>
        </View>
        <View className="items-end">
          <Text className="text-sm font-semibold text-foreground">
            {format(startTime, "EEE, MMM d")}
          </Text>
          <Text className="text-sm text-muted">{format(startTime, "h:mm a")}</Text>
        </View>
      </View>
    </Card>
  );
}

export function MatchEventList({ matchId }: { matchId: Id<"event"> }) {
  const api = useApi();
  const { data: events } = useQuery({
    queryKey: ["match-events", matchId],
    queryFn: () => api.getMatchEvents(matchId),
  });

  return (
    <ScrollView className="bg-card rounded-lg p-4">
      <Text className="text-lg font-heading-semibold text-foreground mb-3">Match Events</Text>

      {events?.map((event: any, idx: number) => {
        const clockMinutes = Math.floor(event.clockSeconds / 60);

        return (
          <View key={event.id} className="flex-row items-center gap-3 py-2">
            <Text className="text-sm text-muted w-12">{clockMinutes}'</Text>
            <View className="flex-row items-center gap-2 flex-1">
              {event.kind === "goal" && (
                <>
                  <Text className="text-2xl">⚽</Text>
                  <Text className="text-foreground">
                    {event.athleteName} {event.goalType === "penalty" ? "(pen)" : ""}
                  </Text>
                </>
              )}
              {event.kind === "card" && (
                <>
                  <Text className="text-2xl">
                    {event.cardType === "yellow" ? "🟨" : event.cardType === "red" ? "🟥" : "🟨🟥"}
                  </Text>
                  <Text className="text-foreground">{event.athleteName}</Text>
                </>
              )}
              {event.kind === "substitution" && (
                <>
                  <Text className="text-lg">🔄</Text>
                  <Text className="text-foreground">
                    <Text className="text-muted">{event.relatedAthleteName}</Text>
                    <Text className="text-muted"> → </Text>
                    {event.athleteName}
                  </Text>
                </>
              )}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}
