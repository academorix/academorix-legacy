import type { StudioBoardView } from "@academorix/api";
import { useSaveStudioBoard, useStudioBoard, useStudioSquad } from "@academorix/api/react";
import {
  canUndo,
  createHistory,
  execute,
  snapPoint,
  surface as surfaceOf,
  totalDuration,
  undo,
  type Id,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, useToast } from "heroui-native";
import { useCallback, useMemo, useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { BoardView } from "@/components/studio/board-view";
import { SequenceView, SwimSetView } from "@/components/studio/set-view";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";

/** Coach board viewer + light editor: playback, drag players (snaps to 0.5 m), undo, save. */
export default function StudioBoardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const board = useStudioBoard(id as Id<"board">);
  return <QueryState query={board}>{(b) => <BoardScreen key={b.id} board={b} />}</QueryState>;
}

function BoardScreen({ board }: { board: StudioBoardView }) {
  // `?renderer=svg` shows the SVG fallback (QA / comparison); Skia is the native default.
  const renderer =
    useLocalSearchParams<{ renderer?: string }>().renderer === "svg" ? "svg" : undefined;
  const { width } = useWindowDimensions();
  const { toast } = useToast();
  const [history, setHistory] = useState(() => createHistory(board.content));
  const [savedRev, setSavedRev] = useState(0);
  const [version, setVersion] = useState(board.version);
  const [playing, setPlaying] = useState(false);
  const squadQ = useStudioSquad(board.teamId);
  const squad = useMemo(
    () => new Map((squadQ.data?.players ?? []).map((p) => [p.athleteId as string, p])),
    [squadQ.data],
  );
  const save = useSaveStudioBoard();
  const content = history.present;
  const dirty = history.revision !== savedRev;
  const s = surfaceOf(content.surfaceId);

  const onMove = useCallback(
    (tokenId: string, x: number, y: number) => {
      setHistory((h) => {
        const t = h.present.tokens.find((k) => k.id === tokenId);
        if (!t) return h;
        const p = snapPoint({ x, y }, { grid: 0.5, bounds: s.viewBox }).point;
        return execute(h, { type: "translate", ids: [tokenId], dx: p.x - t.x, dy: p.y - t.y });
      });
      void Haptics.selectionAsync();
    },
    [s.viewBox],
  );

  const doSave = () => {
    const rev = history.revision;
    save.mutate(
      {
        id: board.id,
        version,
        title: board.title,
        sportKey: board.sportKey,
        teamId: board.teamId,
        content,
        sharedWithAthletes: board.sharedWithAthletes,
        drillId: board.drillId,
      },
      {
        onSuccess: (b) => {
          setVersion(b.version);
          setSavedRev(rev);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ variant: "success", label: "Board saved" });
        },
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: "Couldn't save",
            description: e instanceof Error ? e.message : undefined,
          }),
      },
    );
  };

  const notes = content.tokens.filter((t) => t.note);

  return (
    <Screen>
      <Stack.Screen options={{ title: board.title }} />
      {content.mode === "field" ? (
        <>
          <BoardView
            renderer={renderer}
            accessibilityLabel={`${board.title}: ${s.label} with ${content.tokens.length} players`}
            content={content}
            editable={board.canEdit}
            playing={playing}
            squad={squad}
            width={width - 32}
            onMoveToken={board.canEdit ? onMove : undefined}
            onPlaybackEnd={() => setPlaying(false)}
          />
          <View className="flex-row flex-wrap gap-2">
            {totalDuration(content) > 0 ? (
              <Button
                variant={playing ? "secondary" : "primary"}
                onPress={() => setPlaying((p) => !p)}
              >
                <Button.Label className="font-body-semibold">
                  {playing ? "Stop" : `Play (${content.frames.length} steps)`}
                </Button.Label>
              </Button>
            ) : null}
            {board.canEdit ? (
              <>
                <Button
                  isDisabled={!canUndo(history)}
                  variant="secondary"
                  onPress={() => setHistory(undo)}
                >
                  <Button.Label className="font-body-semibold">Undo</Button.Label>
                </Button>
                <Button
                  isDisabled={!dirty || save.isPending}
                  variant={dirty ? "primary" : "secondary"}
                  onPress={doSave}
                >
                  <Button.Label className="font-body-semibold">
                    {save.isPending ? "Saving…" : dirty ? "Save" : "Saved"}
                  </Button.Label>
                </Button>
              </>
            ) : null}
          </View>
          {board.canEdit ? (
            <Text className="font-body text-sm text-muted">
              Drag a player to move them. Full editing (arrows, zones, steps) is in the console.
            </Text>
          ) : null}
        </>
      ) : content.mode === "sets" && content.swim ? (
        <SwimSetView plan={content.swim} />
      ) : content.sequence ? (
        <SequenceView sequence={content.sequence} />
      ) : null}
      {notes.length ? (
        <Section title="Instructions" pictogram="coach">
          {notes.map((t) => (
            <Card key={t.id} className="gap-1">
              <Heading className="text-base">
                {t.label || t.role}
                {t.role && t.label ? ` · ${t.role}` : ""}
              </Heading>
              <Text className="font-body text-foreground">{t.note}</Text>
            </Card>
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}
