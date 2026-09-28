import { useMyRoles } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { Empty } from "@/components/ui/empty";
import { Heading } from "@/components/ui/typography";

/** Athlete (and guardians for their children): boards and lineups the coach shared, read-only. */
export default function MyRolesScreen() {
  const q = useMyRoles();
  return (
    <QueryState query={q}>
      {(roles) => (
        <Screen onRefresh={() => q.refetch()}>
          <Stack.Screen options={{ title: "My role" }} />
          {!roles.length ? (
            <Empty
              pictogram="coach"
              title="Nothing shared yet"
              description="When your coach shares a tactics board or a lineup you're in, your position and instructions show up here."
            />
          ) : (
            roles.map((r) => (
              <Pressable
                key={`${r.kind}:${r.id}:${r.athleteId}`}
                accessibilityHint="Opens the board with your position highlighted"
                accessibilityLabel={`${r.title}. ${r.role ? `Your role: ${r.role}` : ""}`}
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: "/my-role/[id]",
                    params: { id: r.id, athleteId: r.athleteId },
                  })
                }
              >
                <Card className="gap-2">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Pill label={r.kind === "lineup" ? "Lineup" : "Board"} />
                    {r.role ? <Pill label={r.role} tone="accent" /> : null}
                    {r.team ? (
                      <Text className="font-body text-xs text-muted">{r.team.name}</Text>
                    ) : null}
                  </View>
                  <Heading className="text-base">{r.title}</Heading>
                  {r.note ? (
                    <Text className="font-body text-foreground" numberOfLines={2}>
                      {r.note}
                    </Text>
                  ) : null}
                  <Text className="font-body text-xs text-muted">{r.athleteName}</Text>
                </Card>
              </Pressable>
            ))
          )}
        </Screen>
      )}
    </QueryState>
  );
}
