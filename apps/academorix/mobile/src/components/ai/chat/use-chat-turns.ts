import {
  answering,
  applyError,
  applyFrame,
  assistantLocale,
  historyOf,
  newTurn,
  pressing,
  turnIsOpen,
  turnsFromThread,
  uiSettled,
  type AssistantChatFrame,
  type Turn,
  type TurnAttachment,
} from "@academorix/api";
import {
  assistantKeys,
  useAssistantChat,
  useAssistantDraftFeedback,
  useAssistantThread,
  useDeleteAssistantThread,
  useRenameAssistantThread,
} from "@academorix/api/react";
import type { AssistantQualityMode } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import * as Haptics from "@/src/functions/haptics.function";
import type { AssistantContext } from "@/src/functions/assistant-context.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useToast } from "@/src/functions/toast.function";
import { MOBILE_UI_ACTIONS } from "@/src/functions/ui-tools/runner-model.function";
import { useMobileUiRunner } from "@/src/functions/ui-tools/runner.function";

import type { AskAnswer } from "./ask-card";

/*
 * The mobile sheet's chat turns over `/assistant/chat` protocol v2 (the console panel's rules,
 * shared through `@academorix/api` assistant-turns). One turn per question: the agent's steps,
 * its question picker, the server-built approval card, the checked text and resolved blocks.
 * Stop cancels on the server; Regenerate re-runs the last agent answer there; thumbs go to the
 * drafts feedback endpoint. With `ai.threads` on the server names the conversation (`thread`
 * frame) and the sheet can reopen it; otherwise the turns live while the app runs.
 * Nothing here decides a permission: the server's frames are the answer.
 */

/**
 * The files a question carries (ACA-1513): the clean files' ids, and their names for the bubble
 * (held in memory only, never saved).
 */
export interface QuestionFiles {
  ids: readonly string[];
  attachments: readonly TurnAttachment[];
}

/** A running turn's controller (answer, approve / deny, cancel). */
type LiveTurn = ReturnType<NonNullable<ReturnType<typeof useAssistantChat>>["turn"]>;

export function useChatTurns(
  context: AssistantContext,
  enabled: boolean,
  /** ADR 0037: the server's `features.uiTools` (`ai.uiTools`); off = no UI actions offered. */
  uiTools = false,
  /**
   * ACA-1515: the Assistant's mode for the next question (`features.qualityModes`); null = none
   * sent (the academy's default). A web question carries no mode. The server decides again.
   */
  qualityMode: AssistantQualityMode | null = null,
) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const chat = useAssistantChat();
  const feedback = useAssistantDraftFeedback();
  const renameThread = useRenameAssistantThread();
  const deleteThread = useDeleteAssistantThread();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [threadTitle, setThreadTitle] = useState<string | null>(null);
  /** A saved conversation being opened from the list. */
  const [opening, setOpening] = useState<string | null>(null);
  const openThread = useAssistantThread(opening, enabled);
  const seq = useRef(0);
  const active = useRef<{ id: number; turn: LiveTurn } | null>(null);
  // The open conversation for socket handlers (set with threadId; never read during render).
  const threadRef = useRef<string | null>(null);
  const ui = useMobileUiRunner(context.persona);
  /** What each undo-tier action replaced (Undo in the reply puts it back). */
  const undos = useRef(new Map<string, "light" | "dark" | "system">());
  /** Each sent question's file ids, in memory only, so Try again sends the same files. */
  const sentFiles = useRef(new Map<number, readonly string[]>());

  const busy = turns.some(turnIsOpen) || opening !== null;

  useEffect(() => () => active.current?.turn.cancel(), []);

  // A saved conversation arrived: it replaces what the sheet shows.
  useEffect(() => {
    if (!opening) return;
    if (openThread.data && openThread.data.thread.id === opening) {
      // oxlint-disable-next-line react/set-state-in-effect -- a saved conversation arriving from the server replaces what the sheet shows, once per opened thread
      setTurns(turnsFromThread(openThread.data.messages));
      seq.current = Math.max(seq.current, openThread.data.messages.length);
      threadRef.current = openThread.data.thread.id;
      setThreadId(openThread.data.thread.id);
      setThreadTitle(openThread.data.thread.title);
      setOpening(null);
    } else if (openThread.isError) {
      toastFailure(toast, t("mobile.ai.threads.loadFailed"), openThread.error);
      setOpening(null);
    }
  }, [opening, openThread.data, openThread.isError, openThread.error, t, toast]);

  const update = (id: number, fn: (x: Turn) => Turn) =>
    setTurns((ts) => ts.map((x) => (x.id === id ? fn(x) : x)));
  const patch = (id: number, p: Partial<Turn>) => update(id, (x) => ({ ...x, ...p }));

  /** Stop the running (or waiting) answer; the server drops a waiting question and its token. */
  const stop = () => {
    active.current?.turn.cancel();
    active.current = null;
  };

  /** Start a chat turn after `base` (the turns kept above it). */
  const startTurn = (
    question: string,
    base: readonly Turn[],
    regenerate = false,
    web = false,
    files: QuestionFiles | null = null,
  ) => {
    const id = ++seq.current;
    const created = newTurn(id, question, {
      // A web question (item 11) carries nothing from the screen.
      about: web
        ? { kind: null, label: null }
        : { kind: context.record?.kind ?? null, label: context.record?.label ?? null },
      capability: null,
      subjectId: null,
    });
    // A web question never carries files (the server refuses them too).
    const withFiles = files?.ids.length && !web ? files : null;
    const asked = withFiles ? { ...created, attachments: withFiles.attachments } : created;
    if (withFiles) sentFiles.current.set(id, withFiles.ids);
    setTurns([...base, web ? { ...asked, web: true } : asked]);
    if (!chat) return patch(id, { status: "failed", failure: "generic" });
    stop();
    const onFrame = (f: AssistantChatFrame) => update(id, (x) => applyFrame(x, f, Date.now()));
    const turn = chat.turn(
      {
        question,
        history: historyOf(base),
        // Already allow-listed by buildAssistantContext; the server sanitizes it again.
        context: {
          route: `/${context.screen.key}`,
          kind: context.record?.kind ?? null,
          recordId: context.record?.id ?? null,
          app: "mobile",
          ...(uiTools && !web ? { uiActions: MOBILE_UI_ACTIONS } : {}),
        },
        locale: assistantLocale(locale),
        threadId: threadRef.current,
        regenerate,
        ...(web ? { web: true } : {}),
        // A regenerate re-sends the stored question's own files on the server.
        ...(withFiles ? { attachments: withFiles.ids } : {}),
        ...(qualityMode && !web ? { qualityMode } : {}),
      },
      {
        thread: (f) => {
          onFrame(f);
          threadRef.current = f.threadId;
          setThreadId(f.threadId);
          setThreadTitle(f.title);
        },
        step: onFrame,
        ask: onFrame,
        approval: onFrame,
        ui: (f) => {
          onFrame(f);
          // The app's own check and the person's own session; the server reads a status word.
          void ui.run(f).then((r) => {
            if (r.previous) undos.current.set(f.uiId, r.previous);
            update(id, (x) => uiSettled(x, f.uiId, r.status));
            turn.uiResult(f.uiId, r.status, MOBILE_UI_ACTIONS);
          });
        },
        blocks: (blocks) => onFrame({ t: "blocks", turnId: "", blocks }),
        delta: (text) => onFrame({ t: "delta", text }),
        done: (f) => {
          onFrame(f);
          if (active.current?.id === id) active.current = null;
          if (f.threadId) void qc.invalidateQueries({ queryKey: assistantKeys.threads });
        },
        error: (e) => {
          update(id, (x) => applyError(x, e, Date.now()));
          if (e.open) {
            // The server refused the answer or press (AGENTS.md rule 4); the card stays open.
            // The stream's frame is not an ApiError: its message is the server's own words.
            if (e.message)
              toastFailure(toast, t("mobile.ai.error.generic"), e, { fallback: e.message });
            else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            return;
          }
          if (active.current?.id === id) active.current = null;
          if (threadRef.current) void qc.invalidateQueries({ queryKey: assistantKeys.threads });
        },
      },
    );
    active.current = { id, turn };
  };

  /**
   * `web`: ask on the web (only offered while the server says `features.webSearch`); `files`: the
   * clean files attached (only while it says `features.attachments`).
   */
  const ask = (text: string, web = false, files: QuestionFiles | null = null) => {
    const question = text.trim();
    if (!question || busy) return;
    startTurn(question, turns, false, web, files);
  };

  /**
   * The last answer of an agent turn re-runs on the server; anything else asks again (a web
   * answer asks the web again: it is never in a saved conversation).
   */
  const rerun = (turn: Turn) => {
    if (busy) return;
    const base = turns.filter((x) => x.id !== turn.id);
    const last = !turn.web && turns.at(-1)?.id === turn.id;
    // The same files go again (the files service keeps them for a day and checks them again).
    const ids = sentFiles.current.get(turn.id);
    const files = ids?.length && turn.attachments ? { ids, attachments: turn.attachments } : null;
    startTurn(turn.prompt, base, last && !!turn.agent, !!turn.web, files);
  };

  const answer = (turn: Turn, a: AskAnswer, label: string) => {
    const live = active.current;
    if (!turn.ask || live?.id !== turn.id) return;
    update(turn.id, (x) => answering(x, label));
    live.turn.answer({ askId: turn.ask.askId, ...a });
  };

  const press = (turn: Turn, which: "approve" | "deny") => {
    const live = active.current;
    if (!turn.approval || live?.id !== turn.id) return;
    update(turn.id, (x) => pressing(x, which));
    // Only this press, on the server-built card, sends the approval.
    if (which === "approve") live.turn.approve(turn.approval.token);
    else live.turn.deny(turn.approval.token);
  };

  /** Undo in the reply: the mode goes back to what it was before Academorix AI changed it. */
  const undo = (turn: Turn, uiId: string) => {
    const previous = undos.current.get(uiId);
    if (!previous) return;
    void Haptics.selectionAsync();
    ui.undoMode(previous);
    undos.current.delete(uiId);
    update(turn.id, (x) => uiSettled(x, uiId, "undone"));
  };

  const rate = (turn: Turn, verdict: "useful" | "wrong") => {
    if (!turn.draftId || turn.feedback === verdict) return;
    const before = turn.feedback ?? null;
    void Haptics.selectionAsync();
    patch(turn.id, { feedback: verdict });
    feedback.mutate(
      { id: turn.draftId, verdict },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ variant: "success", label: t("mobile.ai.feedback.thanks") });
        },
        onError: (e) => {
          patch(turn.id, { feedback: before });
          toastFailure(toast, t("mobile.ai.feedback.failed"), e);
        },
      },
    );
  };

  const newChat = () => {
    stop();
    setTurns([]);
    setThreadId(null);
    threadRef.current = null;
    setThreadTitle(null);
    setOpening(null);
    sentFiles.current.clear();
  };

  const pickThread = (id: string) => {
    if (id === threadId && !opening) return;
    stop();
    setOpening(id);
  };

  /**
   * Rename a conversation: the open one by default, or a saved one from the list (press and hold,
   * ACA-3880). Throws (after the toast) so the editor stays open.
   */
  const rename = async (title: string, id: string | null = threadId) => {
    if (!id) return;
    try {
      const th = await renameThread.mutateAsync({ id, title });
      if (id === threadId) setThreadTitle(th.title);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.ai.threads.renamed") });
    } catch (e) {
      toastFailure(toast, t("mobile.ai.threads.renameFailed"), e);
      throw e;
    }
  };

  /** Delete a conversation: the open one by default, or a saved one from the list (swipe, ACA-3880). */
  const remove = async (id: string | null = threadId) => {
    if (!id) return;
    try {
      await deleteThread.mutateAsync({ id });
      // Deleting the open conversation clears the sheet; another one leaves it as it is.
      if (id === threadId) newChat();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.ai.threads.deleted") });
    } catch (e) {
      toastFailure(toast, t("mobile.ai.threads.deleteFailed"), e);
    }
  };

  return {
    turns,
    busy,
    threadId,
    threadTitle,
    opening,
    ask,
    stop,
    rerun,
    answer,
    press,
    rate,
    undo,
    newChat,
    pickThread,
    rename,
    remove,
  };
}

export type ChatTurns = ReturnType<typeof useChatTurns>;
