import {
  ASK_LIMIT_PER_TURN,
  ASK_MAX_OPTIONS,
  ASK_TEXT_MAX,
  AskUserInput,
  ShowBlocksInput,
  type AskRecordKind,
  type BlockInput,
  isUiResult,
  UI_ACTIONS_PER_TURN,
  type UiActionName,
  type UiApp,
  type UiTier,
} from "@academorix/domain";
import { z } from "zod";

import { blockWords } from "./blocks.function";
import {
  canonicalArgs,
  type ConfirmBinding,
  type ConfirmChannel,
  type ConfirmedWrite,
} from "./confirm-rule.function";
import { cleanDraftBlocks } from "../../assistant/functions/draft-placeholders.function";
import { guardModelFacts } from "../../ai_consent/functions/security/tool-output";
import { approvalEditRoute } from "./approval-edit.function";
import {
  type Disclosure,
  foldDisclosure,
  NO_DISCLOSURE,
} from "../../agent/functions/disclosure.function";
import { Handles, type HandleRecord } from "./handles.function";
import { isSampleToolResult } from "../../agent/functions/sample-facts.function";
import { GUIDE_TOOL, guideWords } from "../../agent/functions/guide.function";
import { PRODUCT_TOOL_BUDGET, selectForRequest } from "./tool-cap.function";
import {
  askFirstOptions,
  askFirstQuestion,
  resolveUiArgs,
  screenActions,
  UI_LIMIT,
} from "../../agent/functions/ui.function";
import type {
  AgentModel,
  AgentOutFrame,
  AgentTool,
  AskOptionWire,
  ModelMessage,
  ModelPart,
  ToolContext,
  ToolResultOutput,
  ToolResultPart,
  UiArgsWire,
  WriteTool,
} from "./types.function";

/*
 * The chat agent's loop core (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md items 1–5). Pure:
 * the model, the tools, the confirmation store and the record lister are injected, so the whole
 * loop is tested with a scripted model.
 *
 * One question ("turn") runs model steps (at most 6; the engine enforces the same budget) until
 * the model answers without calling a tool, or calls `show_blocks`. Between steps:
 * - read tools run as the caller (their own allow-lists) and their `model` facts go back to the
 *   model as tool results, through `guardModelFacts` (threats PI / EX: no free text written by
 *   others, no hidden characters, pages of at most 50 rows); their `raw` facts stay here for
 *   answer blocks;
 * - `ask_user` (no execute) pauses the turn on a server-built question; the answer is validated
 *   against the options the server sent (records re-listed as the caller) and passes the
 *   free-text guard. An answer is never an approval;
 * - a write tool pauses on a server-built approval card bound to a single-use token; the write
 *   runs only when that token comes back from the person's press (`approve`) and the store
 *   accepts it. The token never enters the model's context; nothing the model writes approves.
 * - a UI action (ADR 0037, tools/ui.ts) pauses on a `ui` frame for the person's app; its answer is
 *   a status word (done / undone / declined / unavailable) passed to the model as just that. An
 *   ask-first action first pauses on a server-built yes / no `ask`, and its `ui` frame goes out
 *   only on yes. The tier is the catalogue's; at most UI_ACTIONS_PER_TURN per question.
 * A paused turn is plain JSON (`TurnState`), kept by the caller for 15 minutes.
 *
 * The final text is held until the output checks pass (checks.ts, via `deps.check`); a failing
 * answer is regenerated once (one more step, no tools), then held.
 *
 * A `message_draft` never carries a gap to fill (draft-placeholders.ts): the academy's name goes
 * into its sign-off, lines that are only bracketed gaps go, and a draft with any "[…]" left is
 * sent back to the model to rewrite (MAX_DRAFT_REWRITES times), then the question fails with
 * DRAFT_GAPS rather than show a draft that can't be sent. DRAFT_GAPS and DRAFT_GAPS_REWRITE are
 * English, as every other turn message here (the model reads one; the other is the turn's error).
 */

export const MAX_STEPS = 6;
export const STEP_OUTPUT_TOKENS = 1200;

export const ASK_TOOL = "ask_user";
export const BLOCKS_TOOL = "show_blocks";

export const ASK_LIMIT_REACHED = "Ask limit reached: answer with what you know.";
export const ONE_AT_A_TIME = "One question or change at a time: wait for this answer first.";
export const WRITES_OFF =
  "Changes aren't available in this chat: tell the person where in the app to do it.";
export const WRITES_OFF_OR_UNKNOWN =
  "That tool isn't available here: answer with what you have, or tell the person where in the app to look.";
export const UNKNOWN_HANDLE = "Unknown record: use a handle from a tool result.";
export const ASK_ABOUT_HEALTH =
  "Don't ask about health, injuries or safeguarding: answer without it.";
export const ASK_FAILED_CHECKS =
  "Ask that again in the person's language, without rating or comparing children.";
export const NO_CHOICES = "There is nothing to choose from: answer with what you know.";
export const BLOCKS_ALONE = "Call show_blocks alone, after the other tools have answered.";
export const DECLINED = "The person declined this change.";
export const APPROVAL_EXPIRED = "The approval expired or was already used: ask the person again.";
export const TURN_BUDGET = "This question used its AI budget";
export const ANSWER_HEALTH = "Leave out health or safeguarding details";
export const ANSWER_STALE = "That choice is no longer available";
export const ANSWER_INVALID = "Pick from the options shown";
export const NOT_OPEN = "This question is no longer open";
/** Times the model is asked to rewrite a message draft that still has a gap to fill. */
export const MAX_DRAFT_REWRITES = 2;
export const DRAFT_GAPS_REWRITE =
  "The message draft still has gaps in square brackets. Call show_blocks again with the draft rewritten without any square brackets: leave out a detail you don't have or say it generally, and drop optional lines.";
export const DRAFT_GAPS =
  "The draft still had details to fill in. Ask again with the date, time and place, or write it in the announcement composer.";

/** A refusal shown to the person as-is (`invalid_argument`); the turn stays where it was. */
export class TurnInputError extends Error {
  readonly code = "invalid_argument";
  constructor(message: string) {
    super(message);
    this.name = "TurnInputError";
  }
}

interface PendingAsk {
  kind: "ask";
  askId: string;
  toolCallId: string;
  question: string;
  mode: AskUserInput["mode"];
  options: AskOptionWire[];
  records: AskRecordKind | null;
}

interface PendingApproval {
  kind: "approval";
  token: string;
  toolCallId: string;
  tool: string;
  /**
   * Where the confirmation was issued (`TurnDeps.confirmChannel`); absent in questions saved
   * before ACA-2724, which were all `chat`.
   */
  channel?: ConfirmChannel;
  /** canonicalArgs(model input) and the resolved write (record ids), as bound to the token. */
  args: string;
  subject: Record<string, unknown>;
  expiresAt: number;
}

/** An ask-first UI action waiting for the person's yes / no (a server-built question). */
interface PendingUiAsk {
  kind: "ui_ask";
  askId: string;
  toolCallId: string;
  action: UiActionName;
  tier: UiTier;
  args: UiArgsWire;
}

/** A UI action sent to the person's app, waiting for its status word. */
interface PendingUi {
  kind: "ui";
  uiId: string;
  toolCallId: string;
  action: UiActionName;
  tier: UiTier;
  args: UiArgsWire;
}

type Pending = PendingAsk | PendingApproval | PendingUiAsk | PendingUi;

/** A question in progress (JSON; the caller keeps a paused one for 15 minutes). */
export interface TurnState {
  v: 1;
  turnId: string;
  locale: string;
  system: string;
  /** The conversation the model has seen (no system message). */
  messages: ModelMessage[];
  handles: [string, HandleRecord][];
  /** The latest raw result per tool name (answer blocks read from these). */
  raws: Record<string, unknown>;
  /**
   * Any tool result of this question was marked a sample (the demo engine's output,
   * sample-facts.ts). Kept apart from `raws`, which holds only the latest result per tool name: a
   * second call to the same tool must not drop the "Sample result" block. Absent in turns saved
   * before it (read as false).
   */
  sample?: boolean;
  /**
   * The sample mark and processing place over EVERY tool call of the question (disclosure.ts), so
   * a second call to the same tool, which replaces the first one's raw, never loses a notice.
   * Absent in turns saved before it (their kept raws still count).
   */
  disclosure?: Disclosure;
  asks: number;
  steps: number;
  /** Tool names called (progress and sources; never arguments). */
  tools: string[];
  records: number;
  /** The last step's tool results while one of them waits on the person (null = that slot). */
  results: (ToolResultPart | null)[];
  pending: Pending | null;
  blocks: BlockInput[] | null;
  regenerated: boolean;
  /** UI actions sent this question (ADR 0037; absent in turns saved before UI tools). */
  ui?: number;
  /** The UI actions the person's screen registered (catalogue names; updated by `uiResult`). */
  screen?: string[];
  /** The app asking ("console" | "mobile"), for guide anchors and spotlight. */
  app?: UiApp | null;
  /** The academy's name from the tenant (server-side), for a message draft's sign-off. */
  academyName?: string | null;
  /** Message-draft rewrites asked for this question (absent = none). */
  draftRewrites?: number;
}

export interface TurnDeps {
  model: AgentModel;
  /** The tools offered to this caller (agent/profile.ts) — write tools only when writes are on. */
  tools: readonly AgentTool[];
  send(f: AgentOutFrame): Promise<void>;
  signal?: AbortSignal;
  /**
   * The channel this question runs in, for its confirmations (ACA-2717, channels/adapter.ts
   * `confirmChannelFor`): `chat` (the in-app card, default) or the chat app a channel adapter
   * answers in (ACA-2724), whose confirmation needs a press recorded from that app's approval
   * controls (approvals/redeem.ts) before the write runs.
   */
  confirmChannel?: ConfirmChannel;
  issueConfirmation(b: ConfirmBinding): Promise<{ token: string; expiresAt: number }>;
  consumeConfirmation(token: string, b: ConfirmBinding): Promise<ConfirmedWrite | null>;
  dropConfirmation(token: string): Promise<void>;
  /** Records the caller can pick from (as the caller; AI-consented athletes only). */
  askOptions(kind: AskRecordKind, handles: Handles): Promise<AskOptionWire[]>;
  /** Special-category stems in a text (checks.ts `specialTerms`). */
  specialTerms(text: string): string[];
  /** The output checks (checks.ts `checkDraft`): pass or hold. */
  check(output: string, sent: string, attempt: number): boolean;
  /** Whether the caller holds an IAM permission (guide anchors, spotlight); default: no. */
  can?(permission: string): boolean;
  /**
   * AI data residency (ACA-2747, policy/residency-api.ts `residencyRefusal`): asked before every
   * read, write preview and approved write; a sentence refuses that tool call. Absent = no check.
   */
  residency?(): Promise<string | null>;
  now?(): number;
}

export type TurnOutcome =
  | { kind: "paused"; state: TurnState }
  | {
      kind: "answered";
      state: TurnState;
      text: string;
      blocks: BlockInput[] | null;
      attempts: number;
    }
  | { kind: "held"; state: TurnState; attempts: number }
  | { kind: "failed"; state: TurnState; code: string; message: string };

export interface NewTurn {
  turnId: string;
  locale: string;
  system: string;
  /** Earlier turns, text only (oldest first). */
  history: readonly { role: "user" | "assistant"; text: string }[];
  /** The question, with the page's allow-listed facts if any. */
  question: string;
  /** Records already known (the record on screen). */
  handles?: readonly [string, HandleRecord][];
  /** The UI actions the screen registered (`ask.context.uiActions`). */
  screen?: readonly string[];
  app?: UiApp | null;
  /** The academy's name from the tenant, read on the server (never from the request). */
  academyName?: string | null;
}

export function newTurn(t: NewTurn): TurnState {
  const messages: ModelMessage[] = t.history.map((h) =>
    h.role === "user"
      ? { role: "user", content: [{ type: "text", text: h.text }] }
      : { role: "assistant", content: [{ type: "text", text: h.text }] },
  );
  messages.push({ role: "user", content: [{ type: "text", text: t.question }] });
  return {
    v: 1,
    turnId: t.turnId,
    locale: t.locale,
    system: t.system,
    messages,
    handles: [...(t.handles ?? [])],
    raws: {},
    sample: false,
    disclosure: NO_DISCLOSURE,
    asks: 0,
    steps: 0,
    tools: [],
    records: 0,
    results: [],
    pending: null,
    blocks: null,
    regenerated: false,
    ui: 0,
    screen: screenActions(t.screen),
    app: t.app ?? null,
    ...(t.academyName ? { academyName: t.academyName } : {}),
  };
}

// --- tool definitions sent to the model ---------------------------------------------------------

const schemaOf = (s: z.core.$ZodType): Record<string, unknown> => {
  const { $schema: _drop, ...rest } = z.toJSONSchema(s, { io: "input" }) as Record<string, unknown>;
  return rest;
};

const ASK_DESCRIPTION = `Ask the person one short question when you need a choice to go on. mode: single (pick one), multiple (pick several), yes_no, or text (a short answer, at most ${ASK_TEXT_MAX} characters). For single / multiple give either 2 to ${ASK_MAX_OPTIONS} options you write, or records ("team", "child", "session", "athlete") and the app lists the person's own records. At most ${ASK_LIMIT_PER_TURN} questions per answer. Never use it to ask for approval of a change.`;

const BLOCKS_DESCRIPTION =
  "Show the answer's figures, records, timeline or next step as blocks, once, at the end. Values are references {call: tool name, path: where in that tool's result}; records are handles (r1…). Never type a number. A message_draft block carries a message you wrote (title, body, suggested audience and channels) for the person to edit and send themselves; use it only when your instructions say so.";

export function toolDefinitions(tools: readonly AgentTool[]) {
  // Backstop (ACA-2131): the caller already chose what to offer (chat-agent.ts); a list that is
  // still too long for the engine is cut here, so no request can exceed REQUEST_TOOL_CAP.
  const offered = selectForRequest(tools, {}, PRODUCT_TOOL_BUDGET).kept;
  const defs = [
    ...offered.map((t) => ({ name: t.name, description: t.description, schema: t.input })),
    { name: ASK_TOOL, description: ASK_DESCRIPTION, schema: AskUserInput as z.ZodType },
    { name: BLOCKS_TOOL, description: BLOCKS_DESCRIPTION, schema: ShowBlocksInput as z.ZodType },
  ];
  // Sorted by name so the prefix the provider caches is stable.
  return defs
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((d) => ({
      type: "function" as const,
      name: d.name,
      description: d.description,
      inputSchema: schemaOf(d.schema) as never,
    }));
}

// --- one model step -----------------------------------------------------------------------------

interface StepResult {
  text: string;
  calls: { toolCallId: string; toolName: string; input: string }[];
  error?: { code: string; message: string };
}

async function runStep(
  deps: TurnDeps,
  s: TurnState,
  toolChoice: "auto" | "none",
): Promise<StepResult> {
  const res = await deps.model.doStream({
    prompt: [{ role: "system", content: s.system }, ...s.messages],
    tools: toolDefinitions(deps.tools),
    toolChoice: { type: toolChoice },
    maxOutputTokens: STEP_OUTPUT_TOKENS,
    ...(deps.signal ? { abortSignal: deps.signal } : {}),
  });
  const reader = res.stream.getReader();
  const out: StepResult = { text: "", calls: [] };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const p = value as ModelPart;
    if (p.type === "text-delta") out.text += p.delta;
    else if (p.type === "tool-call") out.calls.push(p);
    else if (p.type === "error") {
      const e = p.error as { code?: unknown; message?: unknown } | undefined;
      out.error = {
        code: typeof e?.code === "string" ? e.code : "unavailable",
        message:
          typeof e?.message === "string" && e.message
            ? e.message
            : "Academorix AI didn't answer; try again in a moment",
      };
    }
  }
  return out;
}

// --- tool results -------------------------------------------------------------------------------

const json = (value: unknown): ToolResultOutput => ({
  type: "json",
  value: JSON.parse(JSON.stringify(value ?? null)) as never,
});
const errorText = (value: string): ToolResultOutput => ({ type: "error-text", value });
/** A tool's `model` facts as the model may read them (security/tool-output.ts). */
const factsResult = (value: unknown): ToolResultOutput => json(guardModelFacts(value).value);

const result = (
  c: { toolCallId: string; toolName: string },
  output: ToolResultOutput,
): ToolResultPart => ({
  type: "tool-result",
  toolCallId: c.toolCallId,
  toolName: c.toolName,
  output,
});

const parseInput = (raw: string): unknown => {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return undefined;
  }
};

const messageOf = (e: unknown): string =>
  e instanceof Error && e.message ? e.message.slice(0, 300) : "That didn't work.";

/**
 * Keep a tool's result for the answer blocks (the latest per tool name, through `keepRaw`, which
 * folds its sample mark and processing place into the question's disclosure) and note, for the whole
 * question, whether it was a sample: once any result of the question is marked, the mark stays
 * whatever later calls return.
 */
function keepResult(s: TurnState, name: string, out: { model: unknown; raw?: unknown }): void {
  const raw = out.raw ?? out.model;
  keepRaw(s, name, raw);
  if (isSampleToolResult(raw) || isSampleToolResult(out.model)) s.sample = true;
}

/** Move the finished tool results into the conversation (one tool message per step). */
function flushResults(s: TurnState) {
  const parts = s.results.filter((r): r is ToolResultPart => r !== null);
  if (parts.length) s.messages.push({ role: "tool", content: parts });
  s.results = [];
}

/**
 * Keep a tool's raw result for the answer blocks (the latest per tool name) and fold its sample mark
 * and processing place into the question's disclosure first, so a later call to the same tool can
 * replace the raw but never the notice. The raw it replaces is folded too, for turns saved before
 * `disclosure` existed.
 */
function keepRaw(s: TurnState, name: string, raw: unknown) {
  s.disclosure = foldDisclosure(foldDisclosure(s.disclosure, s.raws[name]), raw);
  s.raws[name] = raw;
}

/**
 * What the model was sent from outside itself: the conversation up to this question, the question,
 * and the tool results since. The leak and language checks allow only special-category terms and
 * words that were in it. Two things are left out on purpose (both found by the eval sets,
 * evals/cases/safeguarding.json and languages.json): the system text — our own instructions name
 * the topics the model must not discuss ("medical", "injuries", "safeguarding") — and the model's
 * own messages in this question, which include the answer being checked, so counting them as sent
 * let any answer pass.
 */
export function sentText(s: TurnState): string {
  let lastUser = -1;
  s.messages.forEach((m, i) => {
    if (m.role === "user") lastUser = i;
  });
  return JSON.stringify(s.messages.filter((m, i) => i <= lastUser || m.role === "tool"));
}

function lastAnswerText(s: TurnState): string {
  for (let i = s.messages.length - 1; i >= 0; i--) {
    const m = s.messages[i]!;
    if (m.role === "user") break;
    if (m.role !== "assistant") continue;
    const t = m.content
      .map((c) => (c.type === "text" ? c.text : ""))
      .join("")
      .trim();
    if (t) return t;
  }
  return "";
}

// --- the loop -----------------------------------------------------------------------------------

type CallOutcome =
  | { kind: "result"; part: ToolResultPart }
  | { kind: "pause"; pending: Pending; frame: AgentOutFrame };

/** The `ui` frame for a UI action (the tier from the catalogue, via the tool). */
const uiFrame = (s: TurnState, p: PendingUi): AgentOutFrame => ({
  t: "ui",
  turnId: s.turnId,
  uiId: p.uiId,
  action: p.action,
  tier: p.tier,
  args: p.args,
});

async function callTool(
  deps: TurnDeps,
  s: TurnState,
  c: { toolCallId: string; toolName: string; input: string },
  handles: Handles,
  pausing: boolean,
): Promise<CallOutcome> {
  const ctx: ToolContext = { handles, locale: s.locale };
  const input = parseInput(c.input);
  const done = (o: ToolResultOutput): CallOutcome => ({ kind: "result", part: result(c, o) });

  if (c.toolName === ASK_TOOL) {
    if (s.asks >= ASK_LIMIT_PER_TURN) return done(errorText(ASK_LIMIT_REACHED));
    if (pausing) return done(errorText(ONE_AT_A_TIME));
    const ask = AskUserInput.safeParse(input);
    if (!ask.success) return done(errorText("Invalid question: check the mode and options."));
    const q = ask.data;
    let options: AskOptionWire[] = [];
    if (q.records) {
      options = (await deps.askOptions(q.records, handles)).slice(0, ASK_MAX_OPTIONS);
      if (!options.length) return done(errorText(NO_CHOICES));
    } else if (q.options) options = q.options.map((o) => ({ id: o.id, label: o.label }));
    else if (q.mode === "yes_no")
      options = [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ];
    const defaults =
      q.default === undefined ? [] : Array.isArray(q.default) ? q.default : [q.default];
    // The model's own words the person will see: the question, its option labels and a free-text
    // default (record options are the server's labels, never the model's).
    const words = [
      q.question,
      ...(q.options ?? []).map((o) => o.label),
      ...(q.mode === "text" ? defaults : []),
    ].join("\n");
    if (deps.specialTerms(words).length) return done(errorText(ASK_ABOUT_HEALTH));
    // The same output checks as the final answer and block labels (checks.ts `checkDraft`: no
    // rating phrases, the person's language, no special-category word it wasn't sent).
    if (!deps.check(words, sentText(s), 1)) return done(errorText(ASK_FAILED_CHECKS));
    s.asks++;
    const askId = `ask${s.asks}`;
    return {
      kind: "pause",
      pending: {
        kind: "ask",
        askId,
        toolCallId: c.toolCallId,
        question: q.question,
        mode: q.mode,
        options,
        records: q.records ?? null,
      },
      frame: {
        t: "ask",
        turnId: s.turnId,
        askId,
        question: q.question,
        mode: q.mode,
        options,
        ...(defaults.length ? { defaultValues: defaults } : {}),
        ...(q.mode === "text" ? { maxLength: ASK_TEXT_MAX } : {}),
      },
    };
  }

  const tool = deps.tools.find((t) => t.name === c.toolName);
  if (!tool) {
    // Not offered to this caller (a write with writes off, a staff tool for a guardian …).
    return done(errorText(WRITES_OFF_OR_UNKNOWN));
  }
  const parsed = z.safeParse(tool.input, input);
  if (!parsed.success) return done(errorText(`Invalid input for ${tool.name}.`));

  if (tool.kind === "ui") {
    if ((s.ui ?? 0) >= UI_ACTIONS_PER_TURN) return done(errorText(UI_LIMIT));
    if (pausing) return done(errorText(ONE_AT_A_TIME));
    const r = resolveUiArgs(tool.action, parsed.data as Record<string, unknown>, {
      handles,
      app: s.app ?? null,
      can: deps.can ?? (() => false),
    });
    if (!r.ok) return done(errorText(r.error));
    s.ui = (s.ui ?? 0) + 1;
    if (tool.tier === "ask_first") {
      // The person's yes comes first, in this same question; the model can't answer it.
      const askId = `ui${s.ui}`;
      const question = askFirstQuestion(tool.action, r.args, s.locale);
      return {
        kind: "pause",
        pending: {
          kind: "ui_ask",
          askId,
          toolCallId: c.toolCallId,
          action: tool.action,
          tier: tool.tier,
          args: r.args,
        },
        frame: {
          t: "ask",
          turnId: s.turnId,
          askId,
          question,
          mode: "yes_no",
          options: askFirstOptions(s.locale),
        },
      };
    }
    const pending: PendingUi = {
      kind: "ui",
      uiId: `ui${s.ui}`,
      toolCallId: c.toolCallId,
      action: tool.action,
      tier: tool.tier,
      args: r.args,
    };
    return { kind: "pause", pending, frame: uiFrame(s, pending) };
  }

  if (tool.kind === "read") {
    const away = deps.residency ? await deps.residency() : null;
    if (away) return done(errorText(away));
    try {
      const out = await tool.run(parsed.data, ctx);
      keepResult(s, tool.name, out);
      s.records += Math.max(0, Math.trunc(out.records ?? 0));
      return done(factsResult(out.model));
    } catch (e) {
      return done(errorText(messageOf(e)));
    }
  }

  // A write: preview as the caller, then wait for the person's press on the approval card.
  if (pausing) return done(errorText(ONE_AT_A_TIME));
  const away = deps.residency ? await deps.residency() : null;
  if (away) return done(errorText(away));
  let preview: Awaited<ReturnType<WriteTool["preview"]>>;
  try {
    preview = await tool.preview(parsed.data, ctx);
  } catch (e) {
    return done(errorText(messageOf(e)));
  }
  const args = canonicalArgs(parsed.data as Record<string, unknown>);
  const channel: ConfirmChannel = deps.confirmChannel ?? "chat";
  const { token, expiresAt } = await deps.issueConfirmation({
    channel,
    tool: tool.name,
    args,
    subject: canonicalArgs(preview.subject),
    turnId: s.turnId,
    toolCallId: c.toolCallId,
  });
  return {
    kind: "pause",
    pending: {
      kind: "approval",
      token,
      toolCallId: c.toolCallId,
      tool: tool.name,
      channel,
      args,
      subject: preview.subject,
      expiresAt,
    },
    frame: {
      t: "approval",
      turnId: s.turnId,
      token,
      tool: tool.name,
      preview: preview.preview,
      expiresAt: new Date(expiresAt).toISOString(),
      edit: approvalEditRoute(tool.name, preview.subject),
    },
  };
}

/** Run steps until the turn answers, pauses on the person, or fails. */
export async function advance(deps: TurnDeps, s: TurnState): Promise<TurnOutcome> {
  const now = deps.now ?? Date.now;
  const handles = new Handles(s.handles);
  const keep = () => {
    s.handles = handles.entries();
  };
  let attempts = s.regenerated ? 2 : 1;
  for (;;) {
    if (s.pending) {
      keep();
      return { kind: "paused", state: s };
    }
    if (s.steps >= MAX_STEPS)
      return { kind: "failed", state: s, code: "resource_exhausted", message: TURN_BUDGET };
    const step = s.steps + 1;
    const started = now();
    await deps.send({ t: "step", turnId: s.turnId, step, phase: "start", tools: [] });
    // The last step answers in words: no more tools.
    const r = await runStep(deps, s, step >= MAX_STEPS || s.regenerated ? "none" : "auto");
    s.steps = step;
    if (r.error) return { kind: "failed", state: s, code: r.error.code, message: r.error.message };

    const content: Extract<ModelMessage, { role: "assistant" }>["content"] = [];
    if (r.text) content.push({ type: "text", text: r.text });
    for (const c of r.calls)
      content.push({
        type: "tool-call",
        toolCallId: c.toolCallId,
        toolName: c.toolName,
        input: parseInput(c.input) ?? {},
      });
    if (content.length) s.messages.push({ role: "assistant", content });

    let final = r.calls.length === 0;
    let draftGaps = false;
    const names: string[] = [];
    let frame: AgentOutFrame | null = null;
    s.results = [];
    for (const c of r.calls) {
      names.push(c.toolName);
      if (c.toolName === BLOCKS_TOOL) {
        const blocks = ShowBlocksInput.safeParse(parseInput(c.input));
        if (r.calls.length > 1) s.results.push(result(c, errorText(BLOCKS_ALONE)));
        else if (!blocks.success)
          s.results.push(result(c, errorText("Invalid blocks: use the catalogue.")));
        else {
          const drafted = cleanDraftBlocks(blocks.data.blocks, {
            academyName: s.academyName ?? null,
          });
          const rewrites = s.draftRewrites ?? 0;
          if (!drafted.remaining.length) {
            s.blocks = drafted.blocks;
            s.results.push(result(c, json({ shown: true })));
            final = true;
          } else if (rewrites < MAX_DRAFT_REWRITES) {
            s.draftRewrites = rewrites + 1;
            s.results.push(result(c, errorText(DRAFT_GAPS_REWRITE)));
          } else draftGaps = true;
        }
        continue;
      }
      const o = await callTool(deps, s, c, handles, s.pending !== null);
      if (o.kind === "result") s.results.push(o.part);
      else {
        s.pending = o.pending;
        s.results.push(null);
        frame = o.frame;
      }
    }
    s.tools.push(...names.filter((n) => n !== ASK_TOOL && n !== BLOCKS_TOOL));
    await deps.send({
      t: "step",
      turnId: s.turnId,
      step,
      phase: "end",
      tools: names,
      ms: Math.max(0, now() - started),
    });
    keep();
    if (draftGaps)
      return { kind: "failed", state: s, code: "failed_precondition", message: DRAFT_GAPS };
    if (s.pending && frame) {
      await deps.send(frame);
      return { kind: "paused", state: s };
    }
    flushResults(s);
    if (!final) continue;

    const text = r.text.trim() || lastAnswerText(s);
    if (!text) return { kind: "failed", state: s, code: "unavailable", message: TURN_BUDGET };
    // Block labels and titles (and a guide's lines) are the model's words too: checked with it.
    const words = [text, blockWords(s.blocks), guideWords(s.raws[GUIDE_TOOL])]
      .filter(Boolean)
      .join("\n");
    if (deps.check(words, sentText(s), attempts))
      return { kind: "answered", state: s, text, blocks: s.blocks, attempts };
    if (s.regenerated || s.steps >= MAX_STEPS) return { kind: "held", state: s, attempts };
    // Regenerate once: drop the held answer (and its blocks), one more step without tools.
    while (s.messages.length && s.messages[s.messages.length - 1]!.role !== "user") {
      const m = s.messages[s.messages.length - 1]!;
      const isAnswer =
        m.role === "assistant"
          ? m.content.every(
              (c) => c.type === "text" || (c.type === "tool-call" && c.toolName === BLOCKS_TOOL),
            )
          : m.role === "tool" &&
            m.content.every((c) => c.type === "tool-result" && c.toolName === BLOCKS_TOOL);
      if (!isAnswer) break;
      s.messages.pop();
    }
    s.blocks = null;
    s.regenerated = true;
    attempts = 2;
  }
}

// --- resuming a paused turn ---------------------------------------------------------------------

export interface AskAnswer {
  askId: string;
  values?: readonly string[];
  text?: string;
  skip?: boolean;
}

/** The person answered the open question: validate it, then go on. */
export async function answer(deps: TurnDeps, s: TurnState, a: AskAnswer): Promise<TurnOutcome> {
  const p = s.pending;
  if (p?.kind === "ui_ask" && p.askId === a.askId) return answerUiAsk(deps, s, p, a);
  if (!p || p.kind !== "ask" || p.askId !== a.askId) throw new TurnInputError(NOT_OPEN);
  let output: ToolResultOutput;
  if (a.skip) output = json({ skipped: true });
  else if (p.mode === "text") {
    const text = (a.text ?? "").trim();
    if (!text || text.length > ASK_TEXT_MAX) throw new TurnInputError(ANSWER_INVALID);
    // The free-text guard: special-category details never reach the model.
    if (deps.specialTerms(text).length) throw new TurnInputError(ANSWER_HEALTH);
    output = json({ answer: text });
  } else {
    const values = [...new Set(a.values ?? [])];
    const single = p.mode === "single" || p.mode === "yes_no";
    if (!values.length || (single && values.length !== 1)) throw new TurnInputError(ANSWER_INVALID);
    const picked = values.map((v) => p.options.find((o) => o.id === v));
    if (picked.some((o) => !o)) throw new TurnInputError(ANSWER_INVALID);
    if (p.records) {
      // Re-listed as the caller now: a record that left their reach (or lost AI consent) is refused.
      const handles = new Handles(s.handles);
      const still = await deps.askOptions(p.records, handles);
      s.handles = handles.entries();
      if (!values.every((v) => still.some((o) => o.id === v)))
        throw new TurnInputError(ANSWER_STALE);
      output = json({ answer: picked.map((o) => o!.label), records: values });
    } else output = json({ answer: picked.map((o) => o!.label) });
  }
  const slot = s.results.indexOf(null);
  s.results[slot] = result({ toolCallId: p.toolCallId, toolName: ASK_TOOL }, output);
  s.pending = null;
  flushResults(s);
  return advance(deps, s);
}

/**
 * The person's press on the approval card. Only a token the store accepts for exactly this
 * write (person, channel, tool, arguments, question, tool call; single use) runs it; any other
 * token is refused and the card stays open.
 */
export async function approve(
  deps: TurnDeps,
  s: TurnState,
  token: string,
  approved: boolean,
): Promise<TurnOutcome> {
  const p = s.pending;
  if (!p || p.kind !== "approval" || typeof token !== "string" || token !== p.token)
    throw new TurnInputError(NOT_OPEN);
  const binding: ConfirmBinding = {
    channel: p.channel ?? "chat",
    tool: p.tool,
    args: p.args,
    subject: canonicalArgs(p.subject),
    turnId: s.turnId,
    toolCallId: p.toolCallId,
  };
  // ACA-2747: residency is asked again before an approved write runs (the region can change while
  // the card waits); a refusal drops the confirmation like a decline.
  const away = approved && deps.residency ? await deps.residency() : null;
  let output: ToolResultOutput;
  if (!approved || away) {
    await deps.dropConfirmation(token);
    output = away ? errorText(away) : { type: "execution-denied", reason: DECLINED };
  } else {
    const yes = await deps.consumeConfirmation(token, binding);
    const tool = deps.tools.find((t): t is WriteTool => t.kind === "write" && t.name === p.tool);
    if (!yes || !tool) output = errorText(APPROVAL_EXPIRED);
    else {
      const handles = new Handles(s.handles);
      try {
        const out = await tool.run(yes, p.subject, { handles, locale: s.locale });
        keepResult(s, tool.name, out);
        output = factsResult(out.model);
      } catch (e) {
        output = errorText(messageOf(e));
      }
      s.handles = handles.entries();
    }
  }
  const slot = s.results.indexOf(null);
  s.results[slot] = result({ toolCallId: p.toolCallId, toolName: p.tool }, output);
  s.pending = null;
  flushResults(s);
  return advance(deps, s);
}

// --- UI actions (ADR 0037) -----------------------------------------------------------------------

/** The status word the model reads for a UI action (never permission, never page content). */
const uiStatus = (status: string): ToolResultOutput => json({ status });

/**
 * The person's yes / no to an ask-first UI action. Yes sends its `ui` frame (only while the action
 * is still offered: `ai.uiTools` and the person's permissions are read again for this resume);
 * no (or skip) tells the model it was declined.
 */
async function answerUiAsk(
  deps: TurnDeps,
  s: TurnState,
  p: PendingUiAsk,
  a: AskAnswer,
): Promise<TurnOutcome> {
  const values = [...new Set(a.values ?? [])];
  if (!a.skip && (values.length !== 1 || (values[0] !== "yes" && values[0] !== "no")))
    throw new TurnInputError(ANSWER_INVALID);
  const yes = !a.skip && values[0] === "yes";
  const offered = deps.tools.some((t) => t.kind === "ui" && t.action === p.action);
  if (yes && offered) {
    const pending: PendingUi = {
      kind: "ui",
      uiId: p.askId,
      toolCallId: p.toolCallId,
      action: p.action,
      tier: p.tier,
      args: p.args,
    };
    s.pending = pending;
    await deps.send(uiFrame(s, pending));
    return { kind: "paused", state: s };
  }
  const slot = s.results.indexOf(null);
  s.results[slot] = result(
    { toolCallId: p.toolCallId, toolName: p.action },
    uiStatus(yes ? "unavailable" : "declined"),
  );
  s.pending = null;
  flushResults(s);
  return advance(deps, s);
}

export interface UiResultInput {
  uiId: string;
  status?: unknown;
  /** The UI actions the screen registers now (after a navigate); catalogue names only. */
  uiActions?: unknown;
}

/**
 * The person's app ran (or didn't run) the UI action. Only the status word goes back to the
 * model: an unknown word reads as `unavailable`, and nothing else the client sent enters the
 * turn. A new screen list (names only) replaces the old one for the next step; the server still
 * offers only the catalogue ∩ that list ∩ the person's permissions.
 */
export async function uiResult(
  deps: TurnDeps,
  s: TurnState,
  r: UiResultInput,
): Promise<TurnOutcome> {
  const p = s.pending;
  if (!p || p.kind !== "ui" || p.uiId !== r.uiId) throw new TurnInputError(NOT_OPEN);
  const status = isUiResult(r.status) ? r.status : "unavailable";
  if (Array.isArray(r.uiActions)) s.screen = screenActions(r.uiActions);
  const slot = s.results.indexOf(null);
  s.results[slot] = result({ toolCallId: p.toolCallId, toolName: p.action }, uiStatus(status));
  s.pending = null;
  flushResults(s);
  return advance(deps, s);
}
