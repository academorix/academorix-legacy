import { useMyRole } from "@academorix/api/react";
import { totalDuration, type ArrowType, type Id } from "@academorix/domain";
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
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

const MOVE: Record<ArrowType, AcademorixMessageKey> = {
  pass: "mobile.myRole.move.pass",
  run: "mobile.myRole.move.run",
  dribble: "mobile.myRole.move.dribble",
  shot: "mobile.myRole.move.shot",
};

/** Read-only "My role": the board with the athlete's token highlighted and their instructions. */
export default function MyRoleScreen() {
  const { t } = useI18n();
  const { id, athleteId } = useLocalSearchParams<{ id: string; athleteId?: string }>();
  const q = useMyRole(id as Id<"board"> | Id<"lineup">, athleteId as Id<"athlete"> | undefined); // i18n-ignore: type cast
  const { width } = useWindowDimensions();
  const [playing, setPlaying] = useState(false);

  return (
    <QueryState query={q}>
      {(v) => {
        const moves = v.role?.arrows.map((a) => t(MOVE[a.type])) ?? [];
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
                {v.role || v.lane ? t("mobile.myRole.yourRole") : t("mobile.myRole.notOnBoard")}
              </Heading>
              {v.role?.token.note ? (
                <Text className="font-body text-foreground">{v.role.token.note}</Text>
              ) : null}
              {moves.length ? (
                <Text className="font-body text-sm text-muted">
                  {v.role && v.role.movesInFrames
                    ? t("mobile.myRole.movesWithSteps", {
                        moves: moves.join(", "),
                        count: v.role.movesInFrames,
                      })
                    : t("mobile.myRole.moves", { moves: moves.join(", ") })}
                </Text>
              ) : null}
            </Card>
            {v.content.mode === "field" ? (
              <>
                <BoardView
                  accessibilityLabel={t("mobile.myRole.boardLabel", { title: v.title })}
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
                      {playing ? t("mobile.myRole.stop") : t("mobile.myRole.play")}
                    </Button.Label>
                  </Button>
                ) : null}
              </>
            ) : v.content.swim ? (
              <SwimSetView laneName={v.lane} plan={v.content.swim} />
            ) : v.content.sequence ? (
              <SequenceView sequence={v.content.sequence} />
            ) : null}
            <Text className="font-body text-xs text-muted">{t("mobile.myRole.sharedBy")}</Text>
          </Screen>
        );
      }}
    </QueryState>
  );
}
