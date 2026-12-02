import type { Money, UiActionName, UiTier } from "@academorix/domain";
import type { LanguageModel } from "ai";
import type { z } from "zod";

import type { AssistantBlockWire } from "./blocks.function";
import type { ConfirmedWrite } from "./confirm-rule.function";
import type { ApprovalEditRoute } from "./approval-edit.function";
import type { Handles } from "./handles.function";
import type { ToolAudience } from "./profile.function";

/*
 * The chat agent's shared types (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md items 1–5). Pure.
 *
 * The model is the AI SDK's provider-level `LanguageModelV4`: in production the remote adapter
 * (services/platform/service-kit/ai/remote-model.ts) that sends each step to `ai.step`; in tests a scripted fake.
 */

export type AgentModel = Extract<LanguageModel, { specificationVersion: "v4" }>;
export type ModelCallOptions = Parameters<AgentModel["doStream"]>[0];
export type ModelPrompt = ModelCallOptions["prompt"];
export type ModelMessage = ModelPrompt[number];
export type ModelPart =
  Awaited<ReturnType<AgentModel["doStream"]>>["stream"] extends ReadableStream<infer P> ? P : never;
export type ToolResultPart = Extract<
  Extract<ModelMessage, { role: "tool" }>["content"][number],
  { type: "tool-result" }
>;
export type ToolResultOutput = ToolResultPart["output"];

/** What a tool sees besides its input: the question's record handles and the locale. */
export interface ToolContext {
  handles: Handles;
  locale: string;
}

/**
 * A read tool's answer: `model` is the allow-listed facts the model reads (records by handle,
 * amounts pre-formatted); `raw` stays on the server for answer blocks (numbers, Money in
 * integer minor units); `records` is audited as a count.
 */
export interface ToolOutput {
  model: unknown;
  raw?: unknown;
  records?: number;
}

/** The server-built approval card (never written by the model). */
export interface ApprovalPreview {
  title: string;
  lines: string[];
  /** What the write charges, in integer minor units (clients show it with formatMoney). */
  amount?: Money | null;
}

interface ToolBase {
  name: string;
  description: string;
  /** Who is offered the tool (agent/profile.ts); the owning service still checks permissions. */
  audiences: readonly ToolAudience[];
  /**
   * The input the model writes (handles, never record ids); validated before anything runs. Any
   * zod schema, classic or zod/mini (the domain's UI action and guide schemas are mini).
   */
  input: z.core.$ZodType;
}

export interface ReadTool extends ToolBase {
  kind: "read";
  run(input: unknown, ctx: ToolContext): Promise<ToolOutput>;
}

/**
 * A write on the person's behalf. `preview` runs read-only as the caller and resolves the input
 * to record ids (`subject`); the write itself runs only with a `ConfirmedWrite` made from the
 * person's press on the approval card, and re-checks it (confirm-rule.ts `assertConfirmed`).
 */
export interface WriteTool extends ToolBase {
  kind: "write";
  preview(
    input: unknown,
    ctx: ToolContext,
  ): Promise<{ preview: ApprovalPreview; subject: Record<string, unknown> }>;
  run(
    confirmed: ConfirmedWrite,
    subject: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<ToolOutput>;
}

/**
 * A client UI action (ADR 0037): the catalogue's name, tier and argument schema. The server checks
 * the arguments, resolves handles and sends a `ui` frame; the person's app runs it with their own
 * session and answers a status word, never a permission.
 */
export interface UiTool extends ToolBase {
  kind: "ui";
  action: UiActionName;
  /** From the catalogue (`@academorix/domain` UI_ACTIONS), never from the model. */
  tier: UiTier;
}

export type AgentTool = ReadTool | WriteTool | UiTool;

/** An option the person can pick in an `ask` (records: the id is the record's handle). */
export interface AskOptionWire {
  id: string;
  label: string;
}

/** A resolved record in a `ui` frame (the handle replaced by the record's id). */
export interface UiRecordWire {
  /** The record type (RECORD_TYPES key). */
  kind: string;
  id: string;
  label: string;
}

/** The checked arguments of a `ui` frame (flat, for Encore's static types). */
export interface UiArgsWire {
  route?: string;
  drawer?: string;
  record?: UiRecordWire;
  list?: string;
  filter?: string;
  value?: string;
  text?: string;
  anchor?: string;
  /** spotlight: the anchor's name for people (i18n key, from the manifest). */
  labelKey?: string;
  flow?: string;
  mode?: string;
  density?: string;
  state?: string;
  locale?: string;
}

/** Server → client frames of a v2 chat turn (flat, for Encore's static types). */
export interface AgentOutFrame {
  /** thread | step | ask | approval | ui | delta | blocks | done | error */
  t: string;
  turnId?: string;
  /** step */
  step?: number;
  phase?: string;
  tools?: string[];
  ms?: number;
  /** ask */
  askId?: string;
  question?: string;
  mode?: string;
  options?: AskOptionWire[];
  defaultValues?: string[];
  maxLength?: number;
  /** approval */
  token?: string;
  tool?: string;
  preview?: ApprovalPreview;
  expiresAt?: string;
  /** The card's Edit: where the person finishes the change by hand (approval-edit.ts). */
  edit?: ApprovalEditRoute | null;
  /** ui (ADR 0037): one catalogued action for the person's app to run. */
  uiId?: string;
  action?: string;
  tier?: string;
  args?: UiArgsWire;
  /** delta */
  text?: string;
  /** blocks (resolved, blocks.ts) */
  blocks?: AssistantBlockWire[];
  /** done */
  id?: string;
  model?: string;
  draftId?: string;
  /**
   * done, only while `ai.credits.tokenPriced` is on (ADR 0038 §11): the question's credits, what
   * the person has left this month and what that is "of" (their cap when it binds, else the
   * academy's allowance), and whether they are at 80% of their own cap. From the ledger, never the
   * model's text.
   */
  credits?: number;
  remaining?: number | null;
  allowance?: number | null;
  nearCap?: boolean;
  /** thread / done, only while `ai.threads` is on: the saved conversation and the answer's message. */
  threadId?: string;
  title?: string;
  messageId?: string;
  /** error */
  code?: string;
  message?: string;
}
