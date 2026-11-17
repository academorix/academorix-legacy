import type { UiApp } from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { turnsFromThread, type Turn } from "../assistant-turns";
import {
  createTurnsCore,
  turnsFailureOf,
  type StartTurnOpts,
  type TurnsCore,
  type TurnsEvents,
  type TurnsFailure,
} from "./assistant-turns-core";
import { assistantKeys, useAssistantChat, useAssistantThread } from "./custom/assistant";

export type { StartTurnOpts, TurnsFailure, UiReply } from "./assistant-turns-core";

/*
 * One assistant conversation for the console panel and the mobile sheet. A thin wrapper over the
 * pure `createTurnsCore` (assistant-turns-core.ts, tested without rendering): the core holds the
 * turns and runs the chat socket; this hook subscribes to it, opens the saved conversation named
 * by `threadId` (`useAssistantThread`), refreshes the saved-conversation list when a turn ends
 * and stops the running turn when the screen goes away.
 *
 * Not in here: the console's sessionStorage copy of the last turns (pass them as `initialTurns`,
 * write `turns` back), quick drafts (`useAssistantRun`) and thumbs (`useAssistantDraftFeedback`).
 * The assistant's answers never carry special-category data and this hook adds no field to them.
 */

export interface UseAssistantTurnsOptions {
  /** The saved conversation to show and continue (null / absent: a new one, named by the server). */
  threadId?: string | null;
  /** Which app is asking: its routes and guide anchors apply. */
  surface: UiApp;
  /** Turns to start with, for a screen that kept them (a reload). */
  initialTurns?: readonly Turn[];
  /** Load the saved conversation (default true; false while the panel is closed). */
  enabled?: boolean;
  /** The server named the conversation (`ai.threads` on): keep this id as `threadId`. */
  onThread?: (id: string, title: string | null) => void;
  /** The server refused an answer or press and the card stays open: tell the person (a toast). */
  onRefused?: (message: string) => void;
}

export interface AssistantTurnsApi {
  turns: readonly Turn[];
  /** Ask a question. False when it is empty or an answer is still running (or a thread is opening). */
  startTurn: (text: string, opts?: StartTurnOpts) => boolean;
  /** Stop: what the Stop button calls. The server aborts the step and drops a waiting question. */
  cancel: () => void;
  /** Approve or deny the current turn's confirmation card (by the card's token or the turn's id). */
  respond: (id: string | number, decision: "approve" | "deny") => void;
  /** Re-run the last question. */
  regenerate: () => boolean;
  /** An answer is streaming, a card is waiting, or the saved conversation is opening. */
  pending: boolean;
  /** Why the last question did not answer; "reload" means the request was aborted. */
  failure: TurnsFailure | null;
  /** Answer the open question of a running turn. */
  answer: TurnsCore["answer"];
  /** Change one turn (a thumbs press, an undone UI action). */
  patch: TurnsCore["patch"];
  /** Add a turn built outside the socket (a quick draft's capability turn); returns its id. */
  append: TurnsCore["append"];
  /** A new conversation: stop and forget the turns and the thread. */
  reset: () => void;
  /** The server-named conversation (null until `ai.threads` names one). */
  conversation: { id: string | null; title: string | null };
}

export function useAssistantTurns(opts: UseAssistantTurnsOptions): AssistantTurnsApi {
  const { threadId = null, surface, initialTurns, enabled = true } = opts;
  const qc = useQueryClient();
  const chat = useAssistantChat();
  // The latest inputs for the socket's handlers (read when a question starts, never in render).
  const [live] = useState(() => ({ chat, opts, qc }));
  useEffect(() => {
    Object.assign(live, { chat, opts, qc });
  });

  const [core] = useState(() =>
    createTurnsCore({
      chat: () => live.chat,
      surface,
      ...(initialTurns ? { initialTurns } : {}),
      events: (): TurnsEvents => ({
        thread: (id, title) => live.opts.onThread?.(id, title),
        refused: (message) => live.opts.onRefused?.(message),
        failed: (failure) => {
          // An admin may have just turned AI off (or a secret may be missing): show the switch.
          if (failure === "off" || failure === "notConfigured")
            void live.qc.invalidateQueries({ queryKey: assistantKeys.aiSettings });
        },
        settled: () => void live.qc.invalidateQueries({ queryKey: assistantKeys.threads }),
      }),
    }),
  );
  const state = useSyncExternalStore(core.subscribe, core.getState, core.getState);

  // A saved conversation the caller asks for that this hook does not hold yet is opened; one it
  // started itself (a `thread` frame) is already here.
  const opening =
    threadId && threadId !== state.threadId && threadId !== state.unreadable ? threadId : null;
  const openThread = useAssistantThread(opening, enabled);
  useEffect(() => {
    if (!opening) return;
    if (openThread.data && openThread.data.thread.id === opening) {
      core.load(turnsFromThread(openThread.data.messages), opening, openThread.data.thread.title);
    } else if (openThread.isError) {
      core.fail(turnsFailureOf(openThread.error), opening);
    }
  }, [core, opening, openThread.data, openThread.isError, openThread.error]);

  // The caller went back to "no conversation" (a new chat): forget the old one.
  const previous = useRef(threadId);
  useEffect(() => {
    if (previous.current && !threadId) core.reset();
    previous.current = threadId;
  }, [core, threadId]);

  useEffect(() => () => core.dispose(), [core]);

  return {
    turns: state.turns,
    startTurn: (text, o) => (opening ? false : core.startTurn(text, o)),
    cancel: core.cancel,
    respond: core.respond,
    regenerate: core.regenerate,
    pending: state.pending || opening !== null,
    failure: state.failure,
    answer: core.answer,
    patch: core.patch,
    append: core.append,
    reset: core.reset,
    conversation: { id: state.threadId, title: state.threadTitle },
  };
}
