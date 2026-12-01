import { useMyRole } from "@academorix/api/react";
import { totalDuration, type ArrowType, type Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { BoardView } from "@/src/components/studio/board-view";
import { SequenceView, SwimSetView } from "@/src/components/studio/set-view";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { programmeOf } from "@/src/functions/programme.function";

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
    <QueryState query={q} title={t("mobile.queryState.title.role")}>
      {(v) => {
        const moves = v.role?.arrows.map((a) => t(MOVE[a.type])) ?? [];
        return (
          <Screen onRefresh={() => q.refetch()}>
            <Stack.Screen options={{ title: v.title }} />
            <ToneGlow programme={v.sportKey} testID="myRole.glow" />
            <Rise index={0}>
              <StripeRow
                testID="myRole.role"
                programme={programmeOf(v.sportKey)}
                title={
                  v.role || v.lane ? t("mobile.myRole.yourRole") : t("mobile.myRole.notOnBoard")
                }
                subtitle={v.title}
                trailing={
                  <View className="flex-row flex-wrap items-center justify-end gap-2">
                    {v.role?.token.role ? <Pill label={v.role.token.role} tone="accent" /> : null}
                    {v.lane ? <Pill label={v.lane} tone="accent" /> : null}
                    {v.team ? <Pill label={v.team.name} /> : null}
                  </View>
                }
              >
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
              </StripeRow>
            </Rise>
            {v.content.mode === "field" ? (
              <Rise index={1} className="gap-6">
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
                    testID="myRole.play"
                    accessibilityLabel={playing ? t("mobile.myRole.stop") : t("mobile.myRole.play")}
                    variant={playing ? "secondary" : "primary"}
                    onPress={() => setPlaying((p) => !p)}
                  >
                    <Button.Label className="font-body-semibold">
                      {playing ? t("mobile.myRole.stop") : t("mobile.myRole.play")}
                    </Button.Label>
                  </Button>
                ) : null}
              </Rise>
            ) : v.content.swim ? (
              <Rise index={1}>
                <SwimSetView laneName={v.lane} plan={v.content.swim} />
              </Rise>
            ) : v.content.sequence ? (
              <Rise index={1}>
                <SequenceView sequence={v.content.sequence} />
              </Rise>
            ) : null}
            <Text className="font-body text-xs text-muted">{t("mobile.myRole.sharedBy")}</Text>
          </Screen>
        );
      }}
    </QueryState>
  );
}
