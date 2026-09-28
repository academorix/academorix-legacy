import { useMyRole } from "@academorix/api/react";
import { ARROW_LABEL, totalDuration, type Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { BoardView } from "@/components/studio/board-view";
import { SequenceView, SwimSetView } from "@/components/studio/set-view";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";

/** Read-only "My role": the board with the athlete's token highlighted and their instructions. */
export default function MyRoleScreen() {
  const { id, athleteId } = useLocalSearchParams<{ id: string; athleteId?: string }>();
  const q = useMyRole(id as Id<"board"> | Id<"lineup">, athleteId as Id<"athlete"> | undefined);
  const { width } = useWindowDimensions();
  const [playing, setPlaying] = useState(false);

  return (
    <QueryState query={q}>
      {(v) => {
        const moves = v.role?.arrows.map((a) => ARROW_LABEL[a.type].toLowerCase()) ?? [];
        return (
          <Screen onRefresh={() => q.refetch()}>
            <Stack.Screen options={{ title: v.title }} />
            <Card className="gap-2">
              <View className="flex-row flex-wrap items-center gap-2">
                {v.role?.token.role ? <Pill label={v.role.token.role} tone="accent" /> : null}
                {v.lane ? <Pill label={v.lane} tone="accent" /> : null}
                {v.team ? <Pill label={v.team.name} /> : null}
              </View>
              <Heading className="text-base">
                {v.role || v.lane ? "Your role" : "You're not on this board"}
              </Heading>
              {v.role?.token.note ? (
                <Text className="font-body text-foreground">{v.role.token.note}</Text>
              ) : null}
              {moves.length ? (
                <Text className="font-body text-sm text-muted">
                  Your moves: {moves.join(", ")}
                  {v.role && v.role.movesInFrames
                    ? ` · you move in ${v.role.movesInFrames} step${v.role.movesInFrames === 1 ? "" : "s"}`
                    : ""}
                </Text>
              ) : null}
            </Card>
            {v.content.mode === "field" ? (
              <>
                <BoardView
                  accessibilityLabel={`${v.title}. Your position is highlighted.`}
                  content={v.content}
                  highlightAthleteId={v.athleteId}
                  playing={playing}
                  width={width - 32}
                  onPlaybackEnd={() => setPlaying(false)}
                />
                {totalDuration(v.content) > 0 ? (
                  <Button
                    variant={playing ? "secondary" : "primary"}
                    onPress={() => setPlaying((p) => !p)}
                  >
                    <Button.Label className="font-body-semibold">
                      {playing ? "Stop" : "Play the move"}
                    </Button.Label>
                  </Button>
                ) : null}
              </>
            ) : v.content.swim ? (
              <SwimSetView laneName={v.lane} plan={v.content.swim} />
            ) : v.content.sequence ? (
              <SequenceView sequence={v.content.sequence} />
            ) : null}
            <Text className="font-body text-xs text-muted">Shared by your coach · read-only</Text>
          </Screen>
        );
      }}
    </QueryState>
  );
}
