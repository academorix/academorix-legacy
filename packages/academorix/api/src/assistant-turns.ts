import type { UiResult } from "@academorix/domain";

import {
  aiFailure,
  type AiFailure,
  type AssistantApprovalEdit,
  type AssistantApprovalPreview,
  type AssistantBlock,
  type AssistantCapability,
  type AssistantChatFrame,
  type AssistantThreadMessage,
} from "./assistant";
import {
  attachmentNoticeOf,
  type AttachmentNotice,
  type TurnAttachment,
} from "./assistant-attachments";

/*
 * The assistant's conversation model, pure and shared by the console panel and the mobile sheet
 * (assistant-turns.test.ts). One `Turn` per question: the
 * prompt, the answer as it arrives (v1 text, or the v2 agent's steps, question picker, approval
 * card, checked text and resolved blocks), and what the person did along the way (`trail`).
 * Frames from the chat socket go through `applyFrame`; a saved conversation becomes turns through
 * `turnsFromThread`. Nothing here decides a permission: the server's frames are the answer.
 */

export type TurnStatus = "streaming" | "paused" | "done" | "failed" | "cancelled";

export interface StepView {
  step: number;
  /** Tool names only (the server never sends arguments or results). */
  tools: readonly string[];
  ms: number | null;
  running: boolean;
}

type AskFrame = Extract<AssistantChatFrame, { t: "ask" }>;

export interface AskView {
  askId: string;
  question: string;
  mode: AskFrame["mode"];
  options: readonly { id: string; label: string }[];
  defaultValues: readonly string[];
  maxLength: number | null;
  /** The server refused the last answer (the question stays open). */
  error: string | null;
  /** The answer on its way, as the person will see it in the trail ("" = skipped). */
  pending: string | null;
}

export interface ApprovalView {
  token: string;
  tool: string;
  preview: AssistantApprovalPreview;
  /** Edit: deny the token, then open this flow to finish by hand (null = no Edit). */
  edit?: AssistantApprovalEdit | null;
  expiresAt: string;
  error: string | null;
  /** The person's press on its way. */
  pending: "approve" | "deny" | null;
}

/** What happened during the turn, shown above the answer. */
export type TrailEntry =
  | { kind: "ask"; question: string; answer: string | null }
  | { kind: "approval"; title: string; approved: boolean }
  /**
   * A UI action the app ran for the person (ADR 0037): listed in the reply as a step ("Opened
   * Invoices"); an `undo`-tier one that is `done` offers Undo.
   */
  | {
      kind: "ui";
      uiId: string;
      action: UiFrame["action"];
      tier: UiFrame["tier"];
      args: UiFrame["args"];
      status: "running" | UiResult;
    };

type UiFrame = Extract<AssistantChatFrame, { t: "ui" }>;

export interface Turn {
  id: number;
  prompt: string;
  /** Saved conversation: the question held health or safeguarding words and was not kept. */
  promptRefused?: boolean;
  status: TurnStatus;
  /** The answer as written (or as the person edited it). */
  text: string;
  failure: AiFailure | null;
  /** The server's message for a generic failure (AGENTS.md rule 4), shown instead of the catalog line. */
  message?: string;
  /** What the request was about when it was sent (already sanitized), for the source chip. */
  about: { kind: string | null; label: string | null };
  /** A quick draft re-runs its capability on retry; a chat turn re-asks. */
  capability: AssistantCapability | null;
  subjectId: string | null;
  /** The agent answered (a turn id came back): Regenerate goes to the server. */
  agent?: boolean;
  startedAt?: number | null;
  workedMs?: number | null;
  steps?: readonly StepView[];
  blocks?: readonly AssistantBlock[];
  ask?: AskView | null;
  approval?: ApprovalView | null;
  trail?: readonly TrailEntry[];
  /** The answer's AI draft (thumbs up / down). */
  draftId?: string | null;
  feedback?: "useful" | "wrong" | null;
  /** Saved conversation: the answer was not kept (held, failed, cancelled). */
  notKept?: boolean;
  /**
   * Asked on the web (no-record mode, `features.webSearch`): the answer cites web pages, is never
   * kept in a saved conversation and never goes back to the server as history.
   */
  web?: boolean;
  /**
   * The files sent with the question (ACA-1513): name, type and size for its bubble, held in
   * memory only (a reopened conversation has the server's ids, not these).
   */
  attachments?: readonly TurnAttachment[];
  /** The server refused the question's attachments: which typed refusal, shown under it. */
  attachmentRefusal?: AttachmentNotice | null;
  /**
   * The answer's credits and what the person has left, from the server's ledger (`done`, only
   * while `ai.credits.tokenPriced` is on; ADR 0038). `nearCap`: at 80% of their own cap.
   */
  credits?: number | null;
  remaining?: number | null;
  allowance?: number | null;
  nearCap?: boolean;
}

export function newTurn(
  id: number,
  prompt: string,
  extra: Pick<Turn, "about" | "capability" | "subjectId">,
): Turn {
  return { id, prompt, status: "streaming", text: "", failure: null, ...extra };
}

export const turnIsOpen = (t: Turn) => t.status === "streaming" || t.status === "paused";

/** Move a waiting answer or press into the trail once the turn moves on. */
function commitPending(t: Turn): Turn {
  let trail = t.trail ?? [];
  let ask = t.ask ?? null;
  let approval = t.approval ?? null;
  if (ask && ask.pending !== null) {
    trail = [...trail, { kind: "ask", question: ask.question, answer: ask.pending || null }];
    ask = null;
  }
  if (approval && approval.pending !== null) {
    trail = [
      ...trail,
      { kind: "approval", title: approval.preview.title, approved: approval.pending === "approve" },
    ];
    approval = null;
  }
  return { ...t, trail, ask, approval };
}

const worked = (t: Turn, now: number) =>
  t.startedAt !== undefined && t.startedAt !== null ? Math.max(0, now - t.startedAt) : null;

/** One server frame applied to the turn it belongs to. */
export function applyFrame(turn: Turn, f: AssistantChatFrame, now: number): Turn {
  switch (f.t) {
    case "thread":
      return { ...turn, agent: true };
    case "step": {
      const t = commitPending({ ...turn, agent: true, status: "streaming" });
      const steps = [...(t.steps ?? [])];
      const i = steps.findIndex((s) => s.step === f.step);
      const next: StepView =
        f.phase === "start"
          ? { step: f.step, tools: steps[i]?.tools ?? [], ms: null, running: true }
          : { step: f.step, tools: [...f.tools], ms: f.ms ?? null, running: false };
      if (i >= 0) steps[i] = next;
      else steps.push(next);
      return { ...t, steps, startedAt: t.startedAt ?? now };
    }
    case "ask":
      return {
        ...commitPending(turn),
        agent: true,
        status: "paused",
        ask: {
          askId: f.askId,
          question: f.question,
          mode: f.mode,
          options: f.options,
          defaultValues: f.defaultValues ?? [],
          maxLength: f.maxLength ?? null,
          error: null,
          pending: null,
        },
      };
    case "approval":
      return {
        ...commitPending(turn),
        agent: true,
        status: "paused",
        approval: {
          token: f.token,
          tool: f.tool,
          preview: f.preview,
          expiresAt: f.expiresAt,
          edit: f.edit ?? null,
          error: null,
          pending: null,
        },
      };
    case "ui": {
      const t = commitPending(turn);
      const entry: TrailEntry = {
        kind: "ui",
        uiId: f.uiId,
        action: f.action,
        tier: f.tier,
        args: f.args,
        status: "running",
      };
      return { ...t, agent: true, status: "streaming", trail: [...(t.trail ?? []), entry] };
    }
    case "delta":
      return { ...commitPending(turn), text: turn.text + f.text };
    case "blocks":
      return { ...turn, blocks: f.blocks };
    case "done": {
      const t = commitPending(turn);
      return {
        ...t,
        status: "done",
        text: t.text.trim(),
        agent: t.agent || !!f.turnId,
        draftId: f.draftId || null,
        ...(typeof f.credits === "number"
          ? {
              credits: f.credits,
              remaining: f.remaining ?? null,
              allowance: f.allowance ?? null,
              nearCap: f.nearCap === true,
            }
          : {}),
        workedMs: worked(t, now),
        ask: null,
        approval: null,
        steps: (t.steps ?? []).map((s) => ({ ...s, running: false })),
      };
    }
    case "error":
      return turn;
  }
}

/** What the app did with a `ui` frame (or Undo later): the trail entry's status. */
export function uiSettled(turn: Turn, uiId: string, status: UiResult): Turn {
  return {
    ...turn,
    trail: (turn.trail ?? []).map((e) =>
      e.kind === "ui" && e.uiId === uiId ? { ...e, status } : e,
    ),
  };
}

/** The turn ended without an answer (`cancelled` after Stop), or a refused answer / press. */
export function applyError(
  turn: Turn,
  e: { code: string; message: string; open: boolean },
  now: number,
): Turn {
  if (e.open) {
    if (turn.ask) return { ...turn, ask: { ...turn.ask, pending: null, error: e.message } };
    if (turn.approval)
      return { ...turn, approval: { ...turn.approval, pending: null, error: e.message } };
    return turn;
  }
  const t = commitPending(turn);
  const base = {
    ...t,
    ask: null,
    approval: null,
    workedMs: worked(t, now),
    steps: (t.steps ?? []).map((s) => ({ ...s, running: false })),
  };
  if (e.code === "cancelled") return { ...base, status: "cancelled", failure: null };
  // ACA-1513: a typed refusal of the question's files (type, size, scan, consent, plan …).
  const attachmentRefusal = attachmentNoticeOf(e.code);
  if (attachmentRefusal)
    return {
      ...base,
      status: "failed",
      failure: "generic",
      attachmentRefusal,
      message: e.message || undefined,
    };
  const failure = aiFailure(e.code, e.message);
  return { ...base, status: "failed", failure, message: e.message || undefined };
}

/**
 * ACA-2616: the text a failed answer had already written ("" when none). The stream rejects on a
 * provider error after some text (before, it was cut short without a word); the panel keeps that
 * text, read-only, above "The answer stopped." Nothing for a turn that did not fail, for an answer a
 * saved conversation did not keep, or after the server refused the question's files (that notice
 * stands alone).
 */
export function partialAnswer(turn: Turn): string {
  if (turn.status !== "failed" || turn.notKept || turn.attachmentRefusal) return "";
  return turn.text.trim() ? turn.text : "";
}

/** The person answered the open question (`label` is what they see in the trail; "" = skip). */
export function answering(turn: Turn, label: string): Turn {
  return turn.ask ? { ...turn, ask: { ...turn.ask, pending: label, error: null } } : turn;
}

/** The person pressed Approve or Cancel on the card. */
export function pressing(turn: Turn, press: "approve" | "deny"): Turn {
  return turn.approval
    ? { ...turn, approval: { ...turn.approval, pending: press, error: null } }
    : turn;
}

/** The conversation so far for the model (when the server keeps no thread): answered chat turns. */
export function historyOf(turns: readonly Turn[], max = 6) {
  return (
    turns
      // A web answer never goes back as history: web pages' words stay out of records questions.
      .filter((x) => x.status === "done" && x.capability === null && !x.promptRefused && !x.web)
      .slice(-max)
      .flatMap((x) => [
        { role: "user" as const, text: x.prompt },
        { role: "assistant" as const, text: x.text },
      ])
  );
}

/**
 * A saved conversation as turns: each user message starts a turn; the question picker's
 * questions and the person's answers go to its trail; the assistant message ends it.
 */
export function turnsFromThread(messages: readonly AssistantThreadMessage[]): Turn[] {
  const turns: Turn[] = [];
  let id = 0;
  const empty = { about: { kind: null, label: null }, capability: null, subjectId: null };
  for (const m of messages) {
    const cur = turns.at(-1);
    if (m.role === "user" && m.kind === "message") {
      // Until its answer message comes: no answer was kept (a turn that never finished).
      turns.push({
        ...newTurn(++id, m.text, empty),
        promptRefused: m.status === "refused",
        status: "failed",
        failure: "generic",
        notKept: true,
        agent: true,
      });
      continue;
    }
    if (!cur) continue;
    if (m.kind === "ask") {
      cur.trail = [...(cur.trail ?? []), { kind: "ask", question: m.text, answer: null }];
      continue;
    }
    if (m.kind === "answer") {
      const trail = [...(cur.trail ?? [])];
      const last = trail.at(-1);
      if (last?.kind === "ask") trail[trail.length - 1] = { ...last, answer: m.text || null };
      cur.trail = trail;
      continue;
    }
    // The assistant's answer.
    cur.text = m.status === "done" ? m.text : "";
    cur.blocks = m.blocks ?? [];
    cur.draftId = m.draftId;
    cur.feedback = m.feedback === "useful" || m.feedback === "wrong" ? m.feedback : null;
    cur.steps = m.toolNames.length
      ? [{ step: 1, tools: m.toolNames, ms: null, running: false }]
      : [];
    if (m.status === "done" || m.status === "refused" || cur.promptRefused) {
      cur.status = "done";
      cur.failure = null;
      cur.notKept = false;
    } else {
      cur.notKept = true;
      cur.status = m.status === "cancelled" ? "cancelled" : "failed";
      cur.failure = "generic";
    }
  }
  return turns;
}

// --- the answer text ---------------------------------------------------------------------

/*
 * The answer text's parts (console answer-text.tsx, mobile chat/answer-text.tsx), pure:
 * paragraphs, bullet and numbered lists and heading lines. No HTML is ever produced from the
 * model's text, and no link or image either.
 */

export type AnswerTextBlock =
  | { kind: "p"; lines: string[] }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "h"; text: string };

const BULLET = /^\s*(?:[-*•])\s+(.*)$/;
const NUMBERED = /^\s*\d{1,3}[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

/** Split text into blocks (pure). */
export function answerTextBlocks(text: string): AnswerTextBlock[] {
  const out: AnswerTextBlock[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const last = out.at(-1);
    if (!line.trim()) {
      if (last?.kind === "p" && last.lines.length) out.push({ kind: "p", lines: [] });
      continue;
    }
    const b = BULLET.exec(line);
    const n = b ? null : NUMBERED.exec(line);
    const h = b || n ? null : HEADING.exec(line);
    if (b || n) {
      const kind = b ? "ul" : "ol";
      const item = (b ?? n)![1]!;
      if (last?.kind === kind) last.items.push(item);
      else out.push({ kind, items: [item] });
    } else if (h) out.push({ kind: "h", text: h[1]! });
    else if (last?.kind === "p") last.lines.push(line.trim());
    else out.push({ kind: "p", lines: [line.trim()] });
  }
  return out.filter((x) => x.kind !== "p" || x.lines.length > 0);
}

/** `**bold**` runs within one line (pure); everything else is plain text. */
export function answerInline(text: string): { text: string; bold: boolean }[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter((p) => p !== "")
    .map((p) =>
      p.startsWith("**") && p.endsWith("**") && p.length > 4
        ? { text: p.slice(2, -2), bold: true }
        : { text: p, bold: false },
    );
}
