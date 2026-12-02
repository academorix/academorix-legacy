import { isId } from "@academorix/domain";

import type { HandleRecord } from "../../chat/functions/handles.function";
import type { AssistantBlockWire } from "../../chat/functions/blocks.function";
import { NEW_CHAT, threadTitle } from "./title.function";

/*
 * Saved conversations on the chat socket (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 6,
 * §2.3): what a v2 turn writes to its thread while `ai.threads` is on. Pure over a `ThreadStore`
 * (threads.ts is the Postgres one), so the rules are tested without a database:
 *
 * - `ask` without `threadId` opens a new thread titled with the question (thread-title rules in
 *   title.ts); with `threadId` it continues the caller's own thread (anyone else's answers
 *   not_found), and the history the model sees is the thread's last 12 answered messages (text
 *   only), not what the client sent;
 * - `regenerate` with `threadId` re-runs the thread's last question: everything after it is
 *   dropped and the new answer takes its place;
 * - a question with special-category words is stored as an empty placeholder (status refused,
 *   text '') and never titles a thread (C6); held / failed / cancelled answers keep no text;
 * - the question picker's questions and the person's answers are kept (kind ask / answer), never
 *   an approval token;
 * - every message of a turn carries the athletes whose records the turn read (`turnAthletes`,
 *   `ThreadStore.tagTurn`): a child whose AI consent is withdrawn later has those messages
 *   deleted before the conversation is re-sent, shown or listed (threads.ts `forgetWithdrawn`).
 *
 * With `ai.threads` off none of this runs: chat-agent.ts does not build a recorder.
 */

export const THREAD_HISTORY = 12;
export const MAX_MESSAGE_TEXT = 8000;

export type MessageStatus = "done" | "held" | "refused" | "failed" | "cancelled";

export interface NewThreadMessage {
  role: "user" | "assistant";
  kind: "message" | "ask" | "answer";
  text: string;
  status: MessageStatus;
  blocks?: AssistantBlockWire[] | null;
  toolNames?: string[];
  draftId?: string | null;
  callId?: string | null;
  /** The athletes (ath_…) whose records this turn read (C9). */
  athleteIds?: readonly string[];
  /** A question's attachments (ACA-1513): file ids only, never a name or a link. */
  attachmentIds?: readonly string[];
}

export interface StoredQuestion {
  id: string;
  text: string;
  status: string;
  /** The question's attachments (file ids), re-sent by a regenerate (ACA-1513). */
  attachmentIds?: readonly string[];
}

/** The caller's own threads (every method is scoped to the person by the implementation). */
export interface ThreadStore {
  create(title: string): Promise<{ id: string; title: string }>;
  /**
   * The caller's thread, or null (another person's or another academy's reads as null). `sample`:
   * an earlier answer in it used the demo engine's numbers (`markSample`).
   */
  find(threadId: string): Promise<{ id: string; title: string; sample: boolean } | null>;
  /**
   * Mark the thread as having used sample facts (the demo engine's video numbers): every later
   * answer in it keeps the "Sample result" block and the model is reminded. Never cleared.
   */
  markSample(threadId: string): Promise<void>;
  /** The last `limit` answered messages (kind message, status done), oldest first; before `beforeId` when given. */
  history(
    threadId: string,
    limit: number,
    beforeId?: string,
  ): Promise<{ role: "user" | "assistant"; text: string }[]>;
  /** The thread's last question (role user, kind message). */
  lastQuestion(threadId: string): Promise<StoredQuestion | null>;
  /** Delete every message after `messageId` (a regenerate replaces the old answer). */
  dropAfter(threadId: string, messageId: string): Promise<void>;
  /** Append one message (moves the thread's last-message time); returns its id. */
  append(threadId: string, m: NewThreadMessage): Promise<string>;
  /**
   * A model-written title (item 8), kept only while the thread still has its first-question
   * title (a rename by the owner always wins). Returns whether it was kept.
   */
  retitle(threadId: string, title: string): Promise<boolean>;
  /**
   * Add these athletes to every message of the turn that `questionId` started (the question, the
   * picker's asks and answers, the answer): C9, so a later withdrawal finds them.
   */
  tagTurn(threadId: string, questionId: string, athleteIds: readonly string[]): Promise<void>;
}

/**
 * The athletes whose records a turn read: every athlete handle (a child, a register line, the
 * record on screen, a question-picker option) and the athlete behind a booking handle. Pure.
 */
export function turnAthletes(handles: readonly (readonly [string, HandleRecord])[]): string[] {
  const out = new Set<string>();
  for (const [, r] of handles) {
    if (r.kind === "athlete" && r.id) out.add(r.id);
    const behind = r.data?.athleteId;
    if (typeof behind === "string" && behind) out.add(behind);
  }
  return [...out].sort();
}

/** A thread id or message id the client sent that the caller can't use. */
export class ThreadInputError extends Error {
  constructor(
    readonly code: "not_found" | "invalid_argument",
    message: string,
  ) {
    super(message);
    this.name = "ThreadInputError";
  }
}

export const THREAD_NOT_FOUND = "This conversation no longer exists; start a new one";
export const NOTHING_TO_REGENERATE = "There is no question to answer again in this conversation";

export interface ThreadTurnRequest {
  /** ask | regenerate */
  t: string;
  threadId?: string | null;
  locale: string;
  /** The validated question and the client's history (absent for a regenerate in a thread). */
  parsed: { question: string; history: { role: "user" | "assistant"; text: string }[] } | null;
  /** Special-category words in a text (checks.ts `specialTerms`). */
  special(text: string): boolean;
  /** The question's attachments (file ids, already checked), kept with the question. */
  attachmentIds?: readonly string[];
}

export interface ThreadTurn {
  threadId: string;
  title: string;
  /** The question to answer ('' when refused). */
  question: string;
  /** What the model sees before the question: the thread's own answered messages. */
  history: { role: "user" | "assistant"; text: string }[];
  /** The question held special-category words: answer locally, no model call. */
  refused: boolean;
  /** This question created the thread (its title may become a model-written one, item 8). */
  created: boolean;
  /** The stored question's message id (the turn's first message, for `tagTurn`). */
  questionId: string | null;
  /** An earlier answer of this thread used sample facts (the thread's mark; false for a new one). */
  sample: boolean;
  /** The question's attachments: the frame's for an ask, the stored question's for a regenerate. */
  attachmentIds: string[];
}

const cleanId = (v: unknown): string | null =>
  typeof v === "string" && v.length <= 64 && isId("aiThread", v.trim()) ? v.trim() : null;

/** Whether the frame names a thread (a malformed id answers not_found, never a new thread). */
function threadIdOf(r: ThreadTurnRequest): string | null | undefined {
  if (r.threadId === undefined || r.threadId === null || r.threadId === "") return null;
  return cleanId(r.threadId) ?? undefined;
}

/**
 * Open (or continue) the thread for a v2 question and store the question. Throws
 * ThreadInputError for a thread the caller can't use.
 */
export async function beginThreadTurn(
  store: ThreadStore,
  r: ThreadTurnRequest,
): Promise<ThreadTurn> {
  const named = threadIdOf(r);
  if (named === undefined) throw new ThreadInputError("not_found", THREAD_NOT_FOUND);

  if (named && (r.t === "regenerate" || !r.parsed)) {
    const t = await store.find(named);
    if (!t) throw new ThreadInputError("not_found", THREAD_NOT_FOUND);
    const q = await store.lastQuestion(named);
    if (!q) throw new ThreadInputError("invalid_argument", NOTHING_TO_REGENERATE);
    await store.dropAfter(named, q.id);
    const refused = q.status === "refused" || r.special(q.text);
    return {
      threadId: t.id,
      title: t.title,
      question: refused ? "" : q.text,
      history: refused ? [] : await store.history(named, THREAD_HISTORY, q.id),
      refused,
      created: false,
      questionId: q.id,
      sample: t.sample,
      attachmentIds: refused ? [] : [...(q.attachmentIds ?? [])],
    };
  }

  if (!r.parsed) throw new ThreadInputError("invalid_argument", NOTHING_TO_REGENERATE);
  const { question } = r.parsed;
  const refused = r.special(question);
  let thread: { id: string; title: string };
  let sample = false;
  let history: { role: "user" | "assistant"; text: string }[] = [];
  if (named) {
    const t = await store.find(named);
    if (!t) throw new ThreadInputError("not_found", THREAD_NOT_FOUND);
    thread = t;
    sample = t.sample;
    if (!refused) history = await store.history(named, THREAD_HISTORY);
  } else {
    // A new thread; the client's history (if any) still reaches the model, as without threads,
    // after the same guards (chat-agent.ts drops web answers first): no entry with
    // special-category words, an answer together with its question (C6).
    thread = await store.create(
      refused ? (NEW_CHAT[r.locale] ?? NEW_CHAT.en!) : threadTitle(question, r.locale),
    );
    if (!refused)
      for (const h of r.parsed.history) {
        if (!r.special(h.text)) history.push(h);
        else if (h.role === "assistant" && history.at(-1)?.role === "user") history.pop();
      }
  }
  const questionId = await store.append(thread.id, {
    role: "user",
    kind: "message",
    text: refused ? "" : question.slice(0, MAX_MESSAGE_TEXT),
    status: refused ? "refused" : "done",
    // A refused question keeps nothing, its attachments included (C6).
    attachmentIds: refused ? [] : [...(r.attachmentIds ?? [])],
  });
  return {
    threadId: thread.id,
    title: thread.title,
    question,
    history,
    refused,
    created: !named,
    questionId,
    sample,
    attachmentIds: refused ? [] : [...(r.attachmentIds ?? [])],
  };
}

/**
 * The "Sample result" marks of a finished question (vision engine G-15, agent/sample-facts.ts):
 * the answer carries the sample block when this question used sample facts or an earlier answer
 * of its saved conversation did; the conversation is marked (once, never cleared) when this
 * question used them, so every later answer in it keeps the block. Pure.
 */
export function sampleMarks(
  turnSample: boolean,
  threadSample: boolean,
): { block: boolean; markThread: boolean } {
  return { block: turnSample || threadSample, markThread: turnSample && !threadSample };
}

/** The final answer of a turn as a thread message (text only when answered). */
export function answerMessage(o: {
  status: MessageStatus;
  text?: string;
  blocks?: AssistantBlockWire[] | null;
  toolNames?: readonly string[];
  draftId?: string | null;
  callId?: string | null;
}): NewThreadMessage {
  const done = o.status === "done";
  return {
    role: "assistant",
    kind: "message",
    status: o.status,
    text: done ? (o.text ?? "").slice(0, MAX_MESSAGE_TEXT) : "",
    blocks: done && o.blocks?.length ? o.blocks : null,
    toolNames: [...new Set(o.toolNames ?? [])].slice(0, 20),
    draftId: o.draftId ?? null,
    callId: o.callId ?? null,
  };
}

/** The question picker's question as a thread message. */
export const askMessage = (question: string): NewThreadMessage => ({
  role: "assistant",
  kind: "ask",
  status: "done",
  text: question.slice(0, MAX_MESSAGE_TEXT),
});

/**
 * The person's answer to an open ask as a thread message: the labels they picked, or their text
 * (which already passed the free-text guard), or '' for a skip. Null when the values don't match
 * the ask (the turn refuses it too).
 */
export function answerToAsk(
  pending: { mode: string; options: readonly { id: string; label: string }[] },
  a: { values?: readonly string[]; text?: string; skip?: boolean },
): NewThreadMessage | null {
  let text: string;
  if (a.skip) text = "";
  else if (pending.mode === "text") text = (a.text ?? "").trim();
  else {
    const labels = [...new Set(a.values ?? [])].map(
      (v) => pending.options.find((o) => o.id === v)?.label,
    );
    if (!labels.length || labels.some((l) => l === undefined)) return null;
    text = labels.join(", ");
  }
  return { role: "user", kind: "answer", status: "done", text: text.slice(0, MAX_MESSAGE_TEXT) };
}
