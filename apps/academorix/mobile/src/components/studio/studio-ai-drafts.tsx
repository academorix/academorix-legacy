import { aiFailureOf, assistantLocale } from "@academorix/api";
import { useDraftStudioSession, useProposeStudioBoardChanges } from "@academorix/api/react";
import {
  applyAiOps,
  changedByName,
  createDraft,
  keepable,
  markRemoteChanges,
  setDraftStatus,
  type BoardContent,
  type StudioAiOp,
  type StudioDraft,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { Send, TriangleAlert, X } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";

import { AiResult, type AiRunState } from "@/src/components/ai/ai-result";
import { AiAction } from "@/src/components/ui/ai-action";
import { AiDraftLabel } from "@/src/components/ui/ai-draft-label";
import { AiMark } from "@/src/components/ui/ai-mark";
import { AiThinking } from "@/src/components/ui/ai-thinking";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Card } from "@/src/components/ui/section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Academorix AI drafts on the phone (Coach Studio v2, ADR 0039; behind `studio.layout.v2`). The
 * same contract as the console's AI tab: a request ("Ask", or "Draft a session" while
 * `ai.studio.sessionDraft` is on) becomes drafts that live on this phone only. A remote change to
 * an element a draft touches marks it "Changed by <name>, check again" and disables Keep. Keep
 * hands the ops to the screen (one undoable edit, saved like any other); Stop discards every
 * open draft and takes the AI off the board. The phone keeps its own toolbar.
 */
export interface RemoteChange {
  board: BoardContent;
  byName: string | null;
  seq: number;
}

export function StudioAiDrafts({
  content,
  teamId,
  sessionDraftOn,
  remote,
  initialInstruction,
  onPreview,
  onKeep,
  onAgent,
  onClose,
}: {
  content: BoardContent;
  teamId: string | null;
  sessionDraftOn: boolean;
  /** The latest remote update (Live Boards), to mark drafts. */
  remote: RemoteChange | null;
  initialInstruction?: string;
  onPreview(board: BoardContent | null): void;
  /** Apply these ops as one edit; false when they no longer fit. */
  onKeep(ops: readonly StudioAiOp[]): boolean;
  /** What the AI participant shows: working, idle (drafts open) or off; plus the ids. */
  onAgent(state: "working" | "idle" | "off", drafting: readonly string[]): void;
  onClose(): void;
}) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const propose = useProposeStudioBoardChanges();
  const session = useDraftStudioSession();
  const online = useIsOnline();
  // The AI answered but proposed nothing: say so instead of leaving the card unchanged.
  const [noOps, setNoOps] = useState(false);
  const [text, setText] = useState(initialInstruction?.trim().slice(0, 500) ?? "");
  const [state, setState] = useState<AiRunState>({ status: "idle" });
  const [drafts, setDrafts] = useState<readonly StudioDraft[]>([]);
  const [credits, setCredits] = useState(0);
  const last = useRef<() => void>(() => undefined);
  const pending = propose.isPending || session.isPending;

  // A remote update marks the drafts it touches. Taken when the update's sequence number changes,
  // while rendering (the drafts then show it at once), not from an effect.
  const [seenSeq, setSeenSeq] = useState(remote?.seq);
  if (remote?.seq !== seenSeq) {
    setSeenSeq(remote?.seq);
    if (remote) setDrafts((cur) => markRemoteChanges(cur, remote.board, remote.byName));
  }

  const open = drafts.filter((d) => d.status === "ready" || d.status === "changed");
  const openCount = open.length;
  // The ids the open drafts touch: the same array until the set of ids changes.
  const draftingKey = [...new Set(open.flatMap((d) => Object.keys(d.bases)))].join(",");
  const drafting = useMemo(() => (draftingKey ? draftingKey.split(",") : []), [draftingKey]);
  // The latest `onAgent`, so a new function from the parent does not re-run the effect below.
  const agent = useRef(onAgent);
  useEffect(() => {
    agent.current = onAgent;
  });
  useEffect(() => {
    agent.current(pending ? "working" : openCount ? "idle" : "off", drafting);
  }, [pending, openCount, drafting]);

  const fail = (e: unknown) => {
    setState({ status: "failed", failure: aiFailureOf(e) });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  };
  const ask = () => {
    const instruction = text.trim();
    if (!instruction || pending || !online) return;
    last.current = ask;
    setNoOps(false);
    setState({ status: "running" });
    onPreview(null);
    propose.mutate(
      { content, instruction, locale: assistantLocale(locale) },
      {
        onSuccess: (p) => {
          setState({ status: "idle" });
          setCredits((c) => c + 1);
          setText("");
          setNoOps(p.ops.length === 0);
          if (p.ops.length)
            setDrafts((cur) => [
              ...cur,
              createDraft(content, { id: p.id, title: p.summary, summary: p.summary, ops: p.ops }),
            ]);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        },
        onError: fail,
      },
    );
  };
  const draftSession = () => {
    if (!teamId || pending || !online) return;
    last.current = draftSession;
    setNoOps(false);
    setState({ status: "running" });
    onPreview(null);
    session.mutate(
      { teamId, content, focus: text.trim() || null, locale: assistantLocale(locale) },
      {
        onSuccess: (r) => {
          setState({ status: "idle" });
          setCredits((c) => c + 1);
          setNoOps(!r.blocks.some((b) => b.proposal && b.proposal.ops.length));
          setDrafts((cur) => [
            ...cur.filter((d) => d.status === "kept"),
            ...r.blocks
              .filter((b) => b.proposal && b.proposal.ops.length)
              .map((b) =>
                createDraft(content, {
                  id: b.proposal!.id,
                  title: b.title,
                  summary: b.notes ?? "",
                  ops: b.proposal!.ops as StudioAiOp[],
                }),
              ),
          ]);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        },
        onError: fail,
      },
    );
  };
  const keep = (d: StudioDraft) => {
    onPreview(null);
    if (!keepable(d) || !onKeep(d.ops)) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({ variant: "danger", label: t("mobile.studio.ai.v2.keepFailed") });
      return;
    }
    setDrafts((cur) => setDraftStatus(cur, [d.id], "kept"));
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.show({ variant: "success", label: t("mobile.studio.ai.v2.kept") });
  };
  const stop = () => {
    onPreview(null);
    setDrafts((cur) =>
      setDraftStatus(
        cur,
        open.map((d) => d.id),
        "discarded",
      ),
    );
    void Haptics.selectionAsync();
  };

  return (
    <Card className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-1.5">
          <AiMark size={16} />
          <Text accessibilityRole="header" className="font-heading text-base text-foreground">
            {t("mobile.studio.ai.title")}
          </Text>
        </View>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          className="size-11"
          accessibilityLabel={t("mobile.studio.ai.close")}
          onPress={() => {
            stop();
            onClose();
          }}
        >
          <Icon as={X} size={16} />
        </Button>
      </View>

      {pending ? <AiThinking /> : <AiResult state={state} onRetry={() => last.current()} />}

      {noOps && !pending && !open.length ? (
        <Empty
          compact
          pictogram="session"
          testID="studio.ai.noChanges"
          title={t("mobile.studio.ai.empty")}
        />
      ) : null}

      {open.map((d) => {
        const changed = d.status === "changed";
        return (
          <View key={d.id} className="gap-1.5 rounded-xl border border-separator p-3">
            <Text className="font-body-semibold text-sm text-foreground">
              {d.title ? memberText(d.title) : t("mobile.studio.ai.noSummary")}
            </Text>
            <Text className="font-body text-xs text-muted">
              {t("mobile.studio.ai.changes", { n: d.ops.length })}
            </Text>
            {changed ? (
              <View accessibilityLiveRegion="polite" className="flex-row items-center gap-1">
                <Icon as={TriangleAlert} size={14} color="warning" />
                <Text className="font-body text-xs text-warning">
                  {t("mobile.studio.ai.v2.changedBy", {
                    name: changedByName(d, t("mobile.studio.ai.v2.someoneElse")),
                  })}
                </Text>
              </View>
            ) : null}
            <View className="flex-row flex-wrap gap-2">
              <Button
                size="sm"
                className="min-h-11"
                isDisabled={!keepable(d)}
                accessibilityLabel={t("mobile.studio.ai.v2.keepOne", { title: d.title })}
                onPress={() => keep(d)}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.studio.ai.v2.keep")}
                </Button.Label>
              </Button>
              {!changed ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-11"
                  onPress={() => onPreview(createPreview(content, d))}
                >
                  <Button.Label className="font-body-semibold">
                    {t("mobile.studio.ai.v2.preview")}
                  </Button.Label>
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                className="min-h-11"
                onPress={() => setDrafts((cur) => setDraftStatus(cur, [d.id], "discarded"))}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.studio.ai.v2.discard")}
                </Button.Label>
              </Button>
            </View>
          </View>
        );
      })}

      {open.length || pending ? (
        <Button variant="secondary" className="min-h-11" onPress={stop}>
          <Button.Label className="font-body-semibold">
            {t("mobile.studio.ai.v2.stop")}
          </Button.Label>
        </Button>
      ) : null}

      {sessionDraftOn && teamId ? (
        <AiAction
          action={t("mobile.studio.ai.v2.draftSession")}
          isDisabled={pending || !online}
          working={session.isPending}
          onPress={draftSession}
        />
      ) : null}

      <View className="flex-row items-end gap-2">
        <FormField
          label={t("mobile.studio.ai.input")}
          hideLabel
          className="flex-1"
          value={text}
          onChangeText={setText}
          placeholder={t("mobile.studio.ai.placeholder")}
          inputClassName="font-body"
          inputProps={{ maxLength: 500, returnKeyType: "send", onSubmitEditing: ask }}
        />
        <Button
          isIconOnly
          variant={open.length ? "secondary" : "primary"}
          className="size-11"
          accessibilityLabel={t("mobile.studio.ai.send")}
          isDisabled={!text.trim() || pending || !online}
          onPress={ask}
        >
          <Icon as={Send} mirror size={18} />
        </Button>
      </View>

      {!online ? (
        <Text testID="studio.ai.offline" className="font-body text-sm text-muted">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}

      {credits ? <AiDraftLabel credits={credits} /> : null}
    </Card>
  );
}

/** The board with a draft's ops applied, for the preview (read-only on the field). */
function createPreview(content: BoardContent, d: StudioDraft): BoardContent | null {
  const r = applyAiOps(content, d.ops);
  return r.applied.length ? r.content : null;
}
