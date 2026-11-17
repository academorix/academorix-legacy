import type { UiApp, UiResult } from "@academorix/domain";

import {
  aiFailure,
  aiFailureOf,
  assistantLocale,
  type AiFailure,
  type AssistantChatFrame,
  type AssistantLocale,
} from "../assistant";
import {
  answering,
  applyError,
  applyFrame,
  historyOf,
  newTurn,
  pressing,
  turnIsOpen,
  uiSettled,
  type Turn,
} from "../assistant-turns";
import { isApiError } from "../errors";
import type { AssistantChat, AssistantTurn } from "../http/assistant-chat";

/*
 * The assistant's turn controller, pure (no React): the console panel and the mobile sheet shared
 * one copy of this logic in two places (`assistant-panel.tsx`, `use-chat-turns.ts`); this is the
 * single one. `assistant-turns.tsx` wraps it as `useAssistantTurns`. It holds the turns, starts a
 * chat turn over the socket (`AssistantChat.turn`), routes the server's frames through
 * `applyFrame` / `applyError`, and routes the person's presses (approve, deny, answer, Stop) to the
 * running turn's controller. Nothing here decides a permission: the server's frames are the
 * answer, and the approval token on the server-built card is the only thing a press sends.
 * The turn model and its pure reducers stay in `../assistant-turns`; nothing is duplicated.
 */

/** Why a turn did not answer: the assistant's reasons, or "reload" for an aborted request. */
export type TurnsFailure = AiFailure | "reload";

/** The failure for a server error code (AGENTS.md rule 4: `aborted` means reload). */
export const turnsFailure = (code: string, message: string): TurnsFailure =>
  code === "aborted" ? "reload" : aiFailure(code, message);

/** The failure for a thrown error (a saved conversation that would not load). */
export const turnsFailureOf = (e: unknown): TurnsFailure =>
  isApiError(e, "aborted") ? "reload" : aiFailureOf(e);

type UiFrame = Extract<AssistantChatFrame, { t: "ui" }>;

/** What the app did with a `ui` frame; the controller reports it to the server. */
export interface UiReply {
  (status: UiResult, uiActions?: readonly string[]): void;
}

export interface StartTurnOpts {
  /** The screen the question is asked from (already allow-listed by the app; the server cleans it again). */
  context?: { route?: string; kind?: string | null; recordId?: string | null };
  /** The source chip: what the question was about (a web question carries none). */
  about?: { kind: string | null; label: string | null };
  /** The answer language (default English). */
  locale?: AssistantLocale | string;
  /** Ask on the web (`features.webSearch`): no record, never kept in a conversation. */
  web?: boolean;
  /** The UI actions this screen can run (ADR 0037, `features.uiTools`); ignored for a web question. */
  uiActions?: readonly string[];
  /** Run a `ui` frame with the person's own session, then call `reply`. Absent = "unavailable". */
  onUi?: (frame: UiFrame, reply: UiReply) => void;
}

export interface TurnsState {
  readonly turns: readonly Turn[];
  /** A turn is streaming or waiting for the person. */
  readonly pending: boolean;
  /** The last turn's failure (null while none, cleared by the next question). */
  readonly failure: TurnsFailure | null;
  /** The conversation the server named (null until a `thread` frame, or one was loaded). */
  readonly threadId: string | null;
  readonly threadTitle: string | null;
  /** A saved conversation that would not load (so it is not asked for again). */
  readonly unreadable: string | null;
}

export interface TurnsEvents {
  /** The server named the conversation (`ai.threads` on). */
  thread?(id: string, title: string | null): void;
  /** The server refused an answer or press and the card stays open (AGENTS.md rule 4). */
  refused?(message: string): void;
  /** The turn ended without an answer (not for Stop). */
  failed?(failure: TurnsFailure, message: string): void;
  /** A turn ended (answer, failure or Stop) in a saved conversation: its list is stale. */
  settled?(threadId: string | null): void;
}

export interface TurnsCoreDeps {
  /** The streaming chat, or null without a realtime connection. Read at each question. */
  chat: () => AssistantChat | null;
  surface: UiApp;
  events?: () => TurnsEvents;
  initialTurns?: readonly Turn[];
  threadId?: string | null;
}

export interface TurnsCore {
  getState(): TurnsState;
  subscribe(listener: () => void): () => void;
  /** Ask a question after the turns already here. False when empty or one is still running. */
  startTurn(text: string, opts?: StartTurnOpts): boolean;
  /** Stop the running (or waiting) answer; the server drops a waiting question and its token. */
  cancel(): void;
  /**
   * Approve or deny the server-built card. `id` is the card's token or the turn's id; a press
   * for any other turn is ignored. Only this call sends an approval.
   */
  respond(id: string | number, decision: "approve" | "deny"): void;
  /** Answer the open question of a running turn (`label` is what the trail shows; "" = skip). */
  answer(
    turnId: number,
    a: { askId: string; values?: readonly string[]; text?: string; skip?: boolean },
    label: string,
  ): void;
  /** Re-run the last question (a server regenerate after an agent answer, otherwise ask again). */
  regenerate(): boolean;
  /** Change one turn (a thumbs press, an undone UI action). */
  patch(turnId: number, change: (t: Turn) => Turn): void;
  /**
   * Add a turn built outside the socket (a quick draft's capability turn): `make` gets the next
   * turn id, so ids stay unique; returns that id.
   */
  append(make: (id: number) => Turn): number;
  /** A saved conversation arrived: it replaces the turns. */
  load(turns: readonly Turn[], threadId: string, title: string | null): void;
  /** A new conversation: stop, forget the turns and the thread. */
  reset(): void;
  /** A failure from outside the socket: a saved conversation that would not load. */
  fail(failure: TurnsFailure, unreadable?: string): void;
  /** Stop the running turn (the hook's unmount). Listeners stay: a remount may subscribe again. */
  dispose(): void;
}

export function createTurnsCore(deps: TurnsCoreDeps): TurnsCore {
  let turns: readonly Turn[] = deps.initialTurns ?? [];
  let failure: TurnsFailure | null = null;
  let threadId: string | null = deps.threadId ?? null;
  let threadTitle: string | null = null;
  let unreadable: string | null = null;
  let seq = turns.reduce((m, x) => Math.max(m, x.id), 0);
  let active: { id: number; turn: AssistantTurn } | null = null;
  const listeners = new Set<() => void>();
  /** What each question was asked with, so Regenerate asks it the same way. */
  const asked = new Map<number, StartTurnOpts>();

  let state: TurnsState = snapshot();
  function snapshot(): TurnsState {
    return { turns, pending: turns.some(turnIsOpen), failure, threadId, threadTitle, unreadable };
  }
  const emit = () => {
    state = snapshot();
    for (const l of listeners) l();
  };
  const update = (id: number, fn: (x: Turn) => Turn) => {
    turns = turns.map((x) => (x.id === id ? fn(x) : x));
    emit();
  };
  const events = () => deps.events?.() ?? {};

  const cancel = () => {
    const live = active;
    active = null;
    live?.turn.cancel();
  };

  /** Start a chat turn after `base` (the turns kept above it). */
  const run = (
    question: string,
    base: readonly Turn[],
    regenerate: boolean,
    opts: StartTurnOpts,
  ) => {
    const id = ++seq;
    const web = !!opts.web;
    const first = newTurn(id, question, {
      // A web question carries nothing from the screen.
      about: web ? { kind: null, label: null } : (opts.about ?? { kind: null, label: null }),
      capability: null,
      subjectId: null,
    });
    asked.set(id, opts);
    failure = null;
    turns = [...base, web ? { ...first, web: true } : first];
    const chat = deps.chat();
    if (!chat) {
      failure = "generic";
      turns = turns.map((x) => (x.id === id ? { ...x, status: "failed", failure: "generic" } : x));
      emit();
      return;
    }
    emit();
    cancel();
    const onFrame = (f: AssistantChatFrame) => update(id, (x) => applyFrame(x, f, Date.now()));
    const ctx = opts.context ?? {};
    const turn = chat.turn(
      {
        question,
        history: historyOf(base),
        context: {
          route: ctx.route ?? "/",
          kind: ctx.kind ?? null,
          recordId: ctx.recordId ?? null,
          app: deps.surface,
          ...(opts.uiActions && !web ? { uiActions: opts.uiActions } : {}),
        },
        locale: assistantLocale(opts.locale ?? "en"),
        threadId,
        regenerate,
        ...(web ? { web: true } : {}),
      },
      {
        thread: (f) => {
          onFrame(f);
          threadId = f.threadId;
          threadTitle = f.title;
          emit();
          events().thread?.(f.threadId, f.title);
        },
        step: onFrame,
        ask: onFrame,
        approval: onFrame,
        ui: (f) => {
          onFrame(f);
          const reply: UiReply = (status, uiActions) => {
            update(id, (x) => uiSettled(x, f.uiId, status));
            turn.uiResult(f.uiId, status, uiActions ?? opts.uiActions);
          };
          if (opts.onUi) opts.onUi(f, reply);
          else reply("unavailable");
        },
        blocks: (blocks) => onFrame({ t: "blocks", turnId: "", blocks }),
        delta: (text) => onFrame({ t: "delta", text }),
        done: (f) => {
          onFrame(f);
          if (active?.id === id) active = null;
          if (f.threadId) events().settled?.(f.threadId);
        },
        error: (e) => {
          update(id, (x) => applyError(x, e, Date.now()));
          if (e.open) {
            // The server refused the answer or press (AGENTS.md rule 4); the card stays open.
            if (e.message) events().refused?.(e.message);
            return;
          }
          if (active?.id === id) active = null;
          if (e.code !== "cancelled") {
            failure = turnsFailure(e.code, e.message);
            emit();
            events().failed?.(failure, e.message);
          }
          if (threadId) events().settled?.(threadId);
        },
      },
    );
    // The socket may have ended the turn before `turn()` returned (cancel is synchronous).
    if (turns.some((x) => x.id === id && turnIsOpen(x))) active = { id, turn };
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    startTurn(text, opts = {}) {
      const question = text.trim();
      if (!question || state.pending) return false;
      run(question, turns, false, opts);
      return true;
    },
    cancel,
    respond(id, decision) {
      const live = active;
      const turn = live ? turns.find((x) => x.id === live.id) : undefined;
      if (!live || !turn?.approval) return;
      if (id !== turn.id && id !== turn.approval.token) return;
      const token = turn.approval.token;
      update(turn.id, (x) => pressing(x, decision));
      if (decision === "approve") live.turn.approve(token);
      else live.turn.deny(token);
    },
    answer(turnId, a, label) {
      const live = active;
      const turn = turns.find((x) => x.id === turnId);
      if (!turn?.ask || live?.id !== turnId) return;
      update(turnId, (x) => answering(x, label));
      live.turn.answer(a);
    },
    regenerate() {
      const last = turns.at(-1);
      // A quick draft re-runs its capability (`useAssistantRun`), not here.
      if (!last || state.pending || last.capability) return false;
      const web = !!last.web;
      run(last.prompt, turns.slice(0, -1), !web && !!last.agent, asked.get(last.id) ?? { web });
      return true;
    },
    patch: update,
    append(make) {
      const id = ++seq;
      turns = [...turns, { ...make(id), id }];
      emit();
      return id;
    },
    load(next, id, title) {
      cancel();
      turns = next;
      seq = Math.max(
        seq,
        next.reduce((m, x) => Math.max(m, x.id), 0),
        next.length,
      );
      threadId = id;
      threadTitle = title;
      failure = null;
      unreadable = null;
      emit();
    },
    reset() {
      cancel();
      turns = [];
      threadId = null;
      threadTitle = null;
      failure = null;
      unreadable = null;
      asked.clear();
      emit();
    },
    fail(next, thread) {
      failure = next;
      unreadable = thread ?? unreadable;
      emit();
    },
    dispose() {
      cancel();
    },
  };
}
