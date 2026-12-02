import type { StudioBoardView } from "@academorix/api";
import {
  useAgentPresence,
  useFlag,
  usePresenceRoom,
  useSaveStudioBoard,
  useStudioBoard,
  useStudioSquad,
} from "@academorix/api/react";
import {
  applyAiOps,
  canUndo,
  createHistory,
  execute,
  snapPoint,
  surface as surfaceOf,
  totalDuration,
  undo,
  type BoardContent,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { LayoutGrid } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { BoardView } from "@/src/components/studio/board-view";
import { boardSaveMode } from "@/src/components/studio/live-board-state";
import { useLiveBoard } from "@/src/components/studio/use-live-board";
import { SequenceView, SwimSetView } from "@/src/components/studio/set-view";
import { StudioAiPanel } from "@/src/components/studio/studio-ai";
import { StudioAiDrafts, type RemoteChange } from "@/src/components/studio/studio-ai-drafts";
import { AiMark } from "@/src/components/ui/ai-mark";
import {
  clearStudioHandOff,
  peekStudioHandOff,
  studioPrefill,
} from "@/src/components/studio/studio-handoff";
import { PresenceAvatars } from "@/src/components/presence/presence-avatars";
import { useIsWide } from "@/src/components/ui/adaptive";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Empty } from "@/src/components/ui/empty";
import { Heading } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

/** Tablet tool rail width (Play / Undo / Save stacked beside the field). */
const RAIL_WIDTH = 200;
/** Vertical space the field leaves for the nav bar, safe areas and padding on tablets. */
const HEADER_ALLOWANCE = 160;

/** Coach board viewer + light editor: playback, drag players (snaps to 0.5 m), undo, save. */
export default function StudioBoardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const board = useStudioBoard(id as Id<"board">);
  const { t } = useI18n();
  return (
    <QueryState query={board} title={t("mobile.queryState.title.board")}>
      {(b) => <BoardScreen key={b.id} board={b} />}
    </QueryState>
  );
}

function BoardScreen({ board }: { board: StudioBoardView }) {
  // `?renderer=svg` shows the SVG fallback (QA / comparison); Skia is the native default.
  const params = useLocalSearchParams<{ renderer?: string; ai?: string }>();
  const renderer = params.renderer === "svg" ? "svg" : undefined;
  // Item 13: the assistant's "Try in Coach Studio" hands its instruction over in memory (labelled
  // "from the assistant"); a link's `ai` param fills the panel only while ai.studio.agent is on and
  // is never labelled (studio-handoff.ts). The coach sends it, previews and applies.
  const studioAgentOn = useFlag("ai.studio.agent");
  const [prefill] = useState(() =>
    studioPrefill({
      handedOff: peekStudioHandOff(board.id),
      linked: typeof params.ai === "string" ? params.ai : null,
      agentOn: studioAgentOn,
    }),
  );
  useEffect(() => clearStudioHandOff(), []);
  const aiSuggestion = prefill.instruction;
  const { width, height } = useWindowDimensions();
  // Spec 047: presence for Studio documents (board, lineup, plan).
  const presence = usePresenceRoom(`board:${board.id}` as const);
  // Coach Studio v2 (`studio.layout.v2`): the realistic pitch and the AI drafts card; Academorix
  // AI as a Live Board participant (`ai.studio.liveParticipant`, ADR 0039). Each off = as before.
  const v2 = useFlag("studio.layout.v2");
  const liveAiOn = useFlag("ai.studio.liveParticipant");
  const sessionDraftOn = useFlag("ai.studio.sessionDraft");
  const [agent, setAgent] = useState<{ state: "working" | "idle" | "off"; drafting: string[] }>({
    state: "off",
    drafting: [],
  });
  const [remote, setRemote] = useState<RemoteChange | null>(null);
  const aiOnBoard = v2 && liveAiOn && board.canEdit;
  useAgentPresence(aiOnBoard ? (`board:${board.id}` as const) : null, agent.state);
  // Tablets (width ≥ 600): the field goes full-bleed with the tool rail beside it.
  const wide = useIsWide();
  const { toast } = useToast();
  const { t } = useI18n();
  const online = useIsOnline();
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
  // Studio AI: while a proposal is previewed the field draws it (read-only); history, save and
  // live sync keep the real board until the coach applies it.
  const [aiOpen, setAiOpen] = useState(() => !!aiSuggestion && board.canEdit);
  const [aiPreview, setAiPreview] = useState<BoardContent | null>(null);
  const view = aiPreview ?? content;
  // Spec 047 Phase 2: with Live Boards on, the server persists the shared document — no Save.
  const replacePresent = useCallback(
    (next: BoardContent) => setHistory((h) => (h.present === next ? h : { ...h, present: next })),
    [],
  );
  const liveState = useLiveBoard({
    boardId: board.id,
    canEdit: board.canEdit,
    present: content,
    replacePresent,
    onRemoteChange: v2
      ? (next, byName) => setRemote((r) => ({ board: next, byName, seq: (r?.seq ?? 0) + 1 }))
      : undefined,
    ai: aiOnBoard && agent.state !== "off" ? { cursor: null, drafting: agent.drafting } : null,
  });
  const liveMode = boardSaveMode(liveState);
  // Other members' AI cursors on the board (ADR 0039; the server drops them while the flag is off).
  const aiCursors = aiOnBoard
    ? (liveState?.peers ?? [])
        .filter((p) => p.ai?.cursor)
        .map((p) => ({
          key: p.key,
          label: t("mobile.studio.ai.participant", { name: p.name }),
          cursor: p.ai!.cursor,
        }))
    : undefined;
  const dirty = liveMode === "off" && history.revision !== savedRev;
  const s = surfaceOf(content.surfaceId);

  const onMove = useCallback(
    (tokenId: string, x: number, y: number) => {
      setHistory((h) => {
        const tok = h.present.tokens.find((k) => k.id === tokenId);
        if (!tok) return h;
        const p = snapPoint({ x, y }, { grid: 0.5, bounds: s.viewBox }).point;
        return execute(h, { type: "translate", ids: [tokenId], dx: p.x - tok.x, dy: p.y - tok.y });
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
          toast.show({ variant: "success", label: t("mobile.studio.board.saved") });
        },
        onError: (e) => {
          toastFailure(toast, t("mobile.studio.board.saveFailed"), e);
        },
      },
    );
  };

  const notes = content.tokens.filter((k) => k.note);

  // Phone: the field spans the screen minus the 16px gutters, tools below.
  // Tablet: the field takes what the rail leaves, capped so the whole pitch fits the window
  // height (landscape iPad) — HEADER_ALLOWANCE covers the nav bar and safe areas.
  const boardWidth = wide
    ? Math.max(
        280,
        Math.min(
          width - 32 - RAIL_WIDTH - 16,
          ((height - HEADER_ALLOWANCE) * s.viewBox.w) / s.viewBox.h,
        ),
      )
    : width - 32;

  const tools = (
    <View className={wide ? "gap-2" : "flex-row flex-wrap gap-2"}>
      {totalDuration(content) > 0 ? (
        <Button
          className="min-h-11"
          variant={playing || board.canEdit ? "secondary" : "primary"}
          onPress={() => setPlaying((p) => !p)}
        >
          <Button.Label className="font-body-semibold">
            {playing
              ? t("mobile.studio.board.stop")
              : t("mobile.studio.board.play", { count: content.frames.length })}
          </Button.Label>
        </Button>
      ) : null}
      {board.canEdit ? (
        <>
          <Button
            className="min-h-11"
            isDisabled={!canUndo(history)}
            variant="secondary"
            onPress={() => setHistory(undo)}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.studio.board.undo")}
            </Button.Label>
          </Button>
          {content.mode === "field" ? (
            <Button
              className="min-h-11"
              variant="secondary"
              accessibilityState={{ selected: aiOpen }}
              onPress={() => {
                if (aiOpen) setAiPreview(null);
                setAiOpen(!aiOpen);
              }}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.studio.ai.open")}
              </Button.Label>
            </Button>
          ) : null}
          {liveMode !== "off" ? (
            <Text
              accessibilityLiveRegion="polite"
              className="self-center font-body text-sm text-muted"
            >
              {liveMode === "live"
                ? t("mobile.studio.board.live")
                : t("mobile.studio.board.reconnecting")}
            </Text>
          ) : (
            <Button
              className="min-h-11"
              isDisabled={!dirty || save.isPending || !online}
              variant={dirty ? "primary" : "secondary"}
              onPress={doSave}
            >
              <Button.Label className="font-body-semibold">
                {save.isPending
                  ? t("mobile.studio.board.saving")
                  : dirty
                    ? t("mobile.studio.board.save")
                    : t("mobile.studio.board.savedState")}
              </Button.Label>
            </Button>
          )}
        </>
      ) : null}
    </View>
  );
  const hint = board.canEdit ? (
    <Text className="font-body text-sm text-muted">{t("mobile.studio.board.hint")}</Text>
  ) : null;
  const offlineLine =
    board.canEdit && liveMode === "off" && !online ? (
      <Text testID="studio.board.offline" className="font-body text-sm text-muted">
        {t("mobile.offline.needsConnection")}
      </Text>
    ) : null;
  const field = (
    <BoardView
      renderer={renderer}
      accessibilityLabel={t("mobile.studio.board.a11y", {
        title: board.title,
        surface: s.label,
        count: view.tokens.length,
      })}
      content={view}
      realistic={v2}
      aiCursors={aiCursors}
      editable={board.canEdit && !aiPreview}
      playing={playing}
      squad={squad}
      width={boardWidth}
      onMoveToken={board.canEdit && !aiPreview ? onMove : undefined}
      onPlaybackEnd={() => setPlaying(false)}
    />
  );

  const aiPanel =
    aiOpen && board.canEdit && content.mode === "field" && v2 ? (
      <StudioAiDrafts
        content={content}
        teamId={board.teamId}
        sessionDraftOn={sessionDraftOn}
        remote={remote}
        {...(aiSuggestion ? { initialInstruction: aiSuggestion } : {})}
        onPreview={setAiPreview}
        onKeep={(ops) => {
          const r = applyAiOps(content, ops);
          if (!r.applied.length) return false;
          setHistory((h) =>
            execute(h, { type: "replace", content: applyAiOps(h.present, ops).content }),
          );
          return true;
        }}
        onAgent={(state, drafting) => setAgent({ state, drafting: [...drafting] })}
        onClose={() => setAiOpen(false)}
      />
    ) : aiOpen && board.canEdit && content.mode === "field" ? (
      <StudioAiPanel
        content={content}
        {...(aiSuggestion
          ? { initialInstruction: aiSuggestion, fromAssistant: prefill.fromAssistant }
          : {})}
        onPreview={setAiPreview}
        onApply={(ops) =>
          setHistory((h) =>
            execute(h, { type: "replace", content: applyAiOps(h.present, ops).content }),
          )
        }
        onClose={() => setAiOpen(false)}
      />
    ) : null;

  return (
    <Screen>
      <Stack.Screen options={{ title: board.title }} />
      <PresenceAvatars view={presence} />
      {liveAiOn && presence.agents.length ? (
        <View className="flex-row flex-wrap gap-2">
          {presence.agents.map((p) => {
            const label = t("mobile.studio.ai.participant", { name: p.name });
            const state = t(
              p.state === "editing"
                ? "mobile.studio.ai.participantWorking"
                : "mobile.studio.ai.participantIdle",
            );
            return (
              <View
                key={`${p.userId}:ai`}
                accessible
                accessibilityLabel={`${label}, ${state}`}
                className="flex-row items-center gap-1.5 rounded-full border border-separator px-2.5 py-1"
              >
                <AiMark size={16} working={p.state === "editing"} />
                <Text className="font-body text-xs text-foreground">
                  {label} · {state}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {content.mode === "field" ? (
        wide ? (
          <View className="flex-row items-start gap-4">
            <View className="flex-1 items-center">{field}</View>
            <View style={{ width: RAIL_WIDTH }} className="gap-4">
              {tools}
              {offlineLine}
              {aiPanel}
              {hint}
            </View>
          </View>
        ) : (
          <>
            {field}
            {tools}
            {offlineLine}
            {aiPanel}
            {hint}
          </>
        )
      ) : content.mode === "sets" && content.swim ? (
        <SwimSetView plan={content.swim} />
      ) : content.sequence ? (
        <SequenceView sequence={content.sequence} />
      ) : (
        <Empty
          compact
          testID="studio.board.empty"
          icon={LayoutGrid}
          title={t("mobile.studio.state.boardEmptyTitle")}
          description={t("mobile.studio.state.boardEmptyBody")}
        />
      )}
      {content.mode === "field" && view.tokens.length === 0 ? (
        <Empty
          compact
          testID="studio.board.noTokens"
          icon={LayoutGrid}
          title={t("mobile.studio.state.boardEmptyTitle")}
          description={t("mobile.studio.state.boardEmptyBody")}
        />
      ) : null}
      {notes.length ? (
        <Section title={t("mobile.studio.board.instructions")} pictogram="coach">
          {notes.map((k) => (
            <Card key={k.id} className="gap-1">
              <Heading className="text-base">
                {memberText(k.label || k.role || "")}
                {k.role && k.label ? ` · ${memberText(k.role)}` : ""}
              </Heading>
              <Text className="font-body text-foreground">{memberText(k.note ?? "")}</Text>
            </Card>
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}
